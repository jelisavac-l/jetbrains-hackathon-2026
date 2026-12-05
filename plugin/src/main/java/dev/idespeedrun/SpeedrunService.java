package dev.idespeedrun;

import com.intellij.ide.IdeEventQueue;
import com.intellij.ide.util.PropertiesComponent;
import com.intellij.notification.NotificationGroupManager;
import com.intellij.notification.NotificationType;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.components.Service;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JComponent;
import javax.swing.JPopupMenu;
import javax.swing.Timer;
import java.awt.AWTEvent;
import java.awt.Component;
import java.awt.event.MouseEvent;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Core game state, application service: the current run, the mouse click counter,
 * the Search Everywhere penalty, best times and the action recorder.
 *
 * <p>All mutable state is confined to the EDT: mutations come from the event
 * dispatcher, the action listener, the poll timer and the tool window panel.
 */
@Service(Service.Level.APP)
public final class SpeedrunService {

    public interface StateListener {
        void onStateChanged();
    }

    /** A stored best result for one challenge. */
    public record Best(long millis, int clicks) {
    }

    static final String NOTIFICATION_GROUP = "IDE Speedrun";
    static final long SEARCH_PENALTY_MS = 15_000;

    private static final String BEST_PREFIX = "ide-sr:";
    private static final int POLL_INTERVAL_MS = 100;
    private static final int MAX_RECORDED_ACTIONS = 300;
    private static final Set<String> SEARCH_ACTIONS = Set.of(
            "SearchEverywhere", "GotoAction", "GotoClass", "GotoFile", "GotoSymbol");

    private final List<StateListener> listeners = new CopyOnWriteArrayList<>();
    private final List<JComponent> ownUi = new CopyOnWriteArrayList<>();
    private final Deque<String> recordedActions = new ArrayDeque<>();

    private List<Challenge> challenges = Challenges.load();
    private Challenge selected;

    private Timer pollTimer;
    private boolean running;
    /** True once the goal has been seen unsatisfied during this run. */
    private boolean armed;
    private long startMillis;
    private long penaltyMillis;
    private int clicks;
    private boolean searchLocked = true;
    private boolean searchPenaltyApplied;
    private boolean recording;

    public SpeedrunService() {
        selected = challenges.isEmpty() ? null : challenges.get(0);
        // IdeEventQueue must be touched on the EDT.
        ApplicationManager.getApplication().invokeLater(() ->
                IdeEventQueue.getInstance().addDispatcher(
                        this::countClick, ApplicationManager.getApplication()));
    }

    public static SpeedrunService getInstance() {
        return ApplicationManager.getApplication().getService(SpeedrunService.class);
    }

    // ------------------------------------------------------------- run control

    /** Starts a run on the selected challenge. */
    public void start() {
        if (running || selected == null) {
            return;
        }
        running = true;
        clicks = 0;
        penaltyMillis = 0;
        searchPenaltyApplied = false;
        startMillis = System.currentTimeMillis();
        // If the goal is already true, the player must undo it first:
        // the run only counts once the goal has been seen off.
        armed = !Goals.isSatisfied(selected.goal);
        if (!armed) {
            balloon("Goal already active",
                    "&#8220;" + escape(selected.title) + "&#8221; is already true. "
                            + "Undo it first &#8212; the win only counts once it has been off.",
                    NotificationType.WARNING);
        }
        ensurePollTimer().start();
        fireStateChanged();
    }

    /** Abandons the current run, showing the route and the fact. */
    public void giveUp() {
        if (!running || selected == null) {
            return;
        }
        running = false;
        stopPollTimer();
        balloon("Run abandoned: " + selected.title,
                "Fastest route: <code>" + escape(selected.routeText()) + "</code><br/>"
                        + "Did you know: " + escape(selected.fact),
                NotificationType.INFORMATION);
        fireStateChanged();
    }

    private void win() {
        running = false;
        stopPollTimer();
        long millis = elapsedMillis();
        Best previous = bestTime(selected.id);
        boolean newBest = previous == null || millis < previous.millis();
        if (newBest) {
            saveBest(selected.id, new Best(millis, clicks));
        }

        StringBuilder body = new StringBuilder();
        body.append("<b>").append(formatTime(millis)).append("</b> &#183; ")
                .append(clicks).append(" clicks (par ").append(selected.par()).append(')');
        if (penaltyMillis > 0) {
            body.append(" &#183; includes ").append(penaltyMillis / 1000).append(" s search penalty");
        }
        if (newBest && previous != null) {
            body.append(" &#183; new personal best!");
        }
        body.append("<br/>Fastest route: <code>").append(escape(selected.routeText())).append("</code>");
        body.append("<br/>Did you know: ").append(escape(selected.fact));
        balloon("Found it: " + selected.title, body.toString(), NotificationType.INFORMATION);
        fireStateChanged();
    }

    // --------------------------------------------------------------- IDE input

    /** Called by the action listener for every performed action. */
    public void onActionPerformed(@Nullable String actionId, @Nullable String text) {
        if (recording) {
            record(actionId, text);
        }
        if (!running || selected == null) {
            return;
        }
        if (searchLocked && !searchPenaltyApplied
                && actionId != null && SEARCH_ACTIONS.contains(actionId)) {
            searchPenaltyApplied = true;
            penaltyMillis += SEARCH_PENALTY_MS;
            balloon("Search unlocked",
                    "+" + SEARCH_PENALTY_MS / 1000 + " s penalty for using Search Everywhere.",
                    NotificationType.WARNING);
            fireStateChanged();
        }
        if (armed && Goals.matchesAction(selected.goal, actionId, text)) {
            win();
        }
    }

    /** Counts mouse presses anywhere in the IDE except inside our own tool window. */
    private boolean countClick(AWTEvent event) {
        if (running
                && event instanceof MouseEvent mouse
                && mouse.getID() == MouseEvent.MOUSE_PRESSED
                && !isOwnUi(mouse.getComponent())) {
            clicks++;
            fireStateChanged();
        }
        return false;
    }

    private boolean isOwnUi(@Nullable Component component) {
        if (component == null || ownUi.isEmpty()) {
            return false;
        }
        for (Component current = component; current != null; ) {
            if (ownUi.contains(current)) {
                return true;
            }
            // A popup's parent chain stops at its window; continue via the invoker.
            current = current instanceof JPopupMenu popup ? popup.getInvoker() : current.getParent();
        }
        return false;
    }

    /** 100 ms poll for setting and plugin goals. */
    private void poll() {
        if (!running || selected == null) {
            return;
        }
        boolean satisfied = Goals.isSatisfied(selected.goal);
        if (!armed) {
            armed = !satisfied;
            return;
        }
        if (satisfied) {
            win();
        }
    }

    // ------------------------------------------------------------------- state

    public @NotNull List<Challenge> getChallenges() {
        return challenges;
    }

    public @Nullable Challenge getSelected() {
        return selected;
    }

    /** Selects a challenge; selecting another one mid-run restarts on it. */
    public void select(@Nullable Challenge challenge) {
        if (challenge == null || challenge == selected) {
            return;
        }
        selected = challenge;
        if (running) {
            running = false;
            start();
        }
        fireStateChanged();
    }

    /** Re-reads the challenge list (picks up ~/ide-speedrun/challenges.json). */
    public void reloadChallenges() {
        challenges = Challenges.load();
        if (selected == null || challenges.stream().noneMatch(c -> c.id.equals(selected.id))) {
            selected = challenges.isEmpty() ? null : challenges.get(0);
        }
        fireStateChanged();
    }

    public boolean isRunning() {
        return running;
    }

    public long elapsedMillis() {
        return running ? System.currentTimeMillis() - startMillis + penaltyMillis : 0;
    }

    public int getClicks() {
        return clicks;
    }

    public boolean isSearchLocked() {
        return searchLocked;
    }

    public void setSearchLocked(boolean searchLocked) {
        this.searchLocked = searchLocked;
        fireStateChanged();
    }

    // --------------------------------------------------------------- recorder

    public boolean isRecording() {
        return recording;
    }

    public void setRecording(boolean recording) {
        this.recording = recording;
        if (recording) {
            recordedActions.clear();
        }
        fireStateChanged();
    }

    public @NotNull List<String> getRecordedActions() {
        return new ArrayList<>(recordedActions);
    }

    private void record(@Nullable String actionId, @Nullable String text) {
        recordedActions.addFirst((actionId != null ? actionId : "?") + "  |  " + (text != null ? text : ""));
        while (recordedActions.size() > MAX_RECORDED_ACTIONS) {
            recordedActions.removeLast();
        }
        fireStateChanged();
    }

    // -------------------------------------------------------------- best times

    public @Nullable Best bestTime(@NotNull String challengeId) {
        String raw = PropertiesComponent.getInstance().getValue(BEST_PREFIX + challengeId);
        if (raw == null) {
            return null;
        }
        try {
            String[] parts = raw.split(";");
            return new Best(Long.parseLong(parts[0]), Integer.parseInt(parts[1]));
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static void saveBest(@NotNull String challengeId, @NotNull Best best) {
        PropertiesComponent.getInstance()
                .setValue(BEST_PREFIX + challengeId, best.millis() + ";" + best.clicks());
    }

    // --------------------------------------------------------------- listeners

    public void addListener(@NotNull StateListener listener) {
        if (!listeners.contains(listener)) {
            listeners.add(listener);
        }
    }

    public void removeListener(@NotNull StateListener listener) {
        listeners.remove(listener);
    }

    private void fireStateChanged() {
        for (StateListener listener : listeners) {
            listener.onStateChanged();
        }
    }

    // ------------------------------------------------------- own UI / disposal

    /** Registers a tool window component whose clicks must not be counted. */
    public void registerOwnUi(@NotNull JComponent component) {
        if (!ownUi.contains(component)) {
            ownUi.add(component);
        }
    }

    public void unregisterOwnUi(@NotNull JComponent component) {
        ownUi.remove(component);
    }

    // ------------------------------------------------------------------ helpers

    private Timer ensurePollTimer() {
        if (pollTimer == null) {
            pollTimer = new Timer(POLL_INTERVAL_MS, e -> poll());
        }
        return pollTimer;
    }

    private void stopPollTimer() {
        if (pollTimer != null) {
            pollTimer.stop();
        }
    }

    /** mm:ss.t, matching the web game's clock. */
    public static @NotNull String formatTime(long millis) {
        long tenths = millis / 100;
        return String.format("%02d:%02d.%d", tenths / 600, tenths / 10 % 60, tenths % 10);
    }

    static @NotNull String escape(@Nullable String text) {
        if (text == null) {
            return "";
        }
        return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static void balloon(@NotNull String title, @NotNull String html, @NotNull NotificationType type) {
        NotificationGroupManager.getInstance()
                .getNotificationGroup(NOTIFICATION_GROUP)
                .createNotification(title, html, type)
                .notify(null);
    }
}
