package dev.idespeedrun;

import com.intellij.ui.components.JBCheckBox;
import com.intellij.ui.components.JBList;
import com.intellij.ui.components.JBScrollPane;
import com.intellij.ui.components.JBTextArea;
import com.intellij.util.ui.JBUI;
import org.jetbrains.annotations.NotNull;

import javax.swing.DefaultListModel;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.JToggleButton;
import javax.swing.ListCellRenderer;
import javax.swing.ListSelectionModel;
import javax.swing.SwingUtilities;
import javax.swing.Timer;
import java.awt.BorderLayout;
import java.awt.Component;
import java.awt.FlowLayout;
import java.awt.Font;
import java.util.List;

/**
 * The Speedrun tool window: challenge list with pars and best times,
 * Start / Give up, live timer and click counter, "Lock search" toggle,
 * the "Record action IDs" authoring log and "Reload challenges".
 */
public final class SpeedrunPanel extends JPanel implements SpeedrunService.StateListener {

    private final SpeedrunService service = SpeedrunService.getInstance();

    private final DefaultListModel<Challenge> challengeModel = new DefaultListModel<>();
    private final JBList<Challenge> challengeList = new JBList<>(challengeModel);

    private final JLabel clockLabel = new JLabel("00:00.0");
    private final JLabel clicksLabel = new JLabel(" ");
    private final JButton startButton = new JButton("Start");
    private final JButton giveUpButton = new JButton("Give up");
    private final JBCheckBox lockSearchBox = new JBCheckBox("Lock search (+15 s)", true);
    private final JButton reloadButton = new JButton("Reload challenges");
    private final JToggleButton recordButton = new JToggleButton("Record action IDs");
    private final JBTextArea recordArea = new JBTextArea();
    private final JBScrollPane recordScroll = new JBScrollPane(recordArea);

    /** Repaints the live clock; game logic lives in the service's own poll timer. */
    private final Timer uiTimer = new Timer(100, e -> refreshHud());
    /** Guards against feedback loops while syncing the list selection. */
    private boolean syncingSelection;
    private String lastRecordedText = "";

    public SpeedrunPanel() {
        super(new BorderLayout(0, JBUI.scale(8)));
        setBorder(JBUI.Borders.empty(8));

        challengeList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        challengeList.setCellRenderer(new ChallengeRenderer());
        challengeList.addListSelectionListener(e -> {
            if (!e.getValueIsAdjusting() && !syncingSelection) {
                service.select(challengeList.getSelectedValue());
            }
        });

        startButton.addActionListener(e -> service.start());
        giveUpButton.addActionListener(e -> service.giveUp());
        reloadButton.addActionListener(e -> service.reloadChallenges());
        lockSearchBox.addActionListener(e -> service.setSearchLocked(lockSearchBox.isSelected()));
        recordButton.addActionListener(e -> toggleRecorder(recordButton.isSelected()));

        add(buildToolbar(), BorderLayout.NORTH);
        add(new JBScrollPane(challengeList), BorderLayout.CENTER);
        add(buildFooter(), BorderLayout.SOUTH);

        service.registerOwnUi(this);
        service.addListener(this);
        refreshChallenges();
        onStateChanged();
        uiTimer.start();
    }

    /** Called when the tool window content is disposed. */
    void disposePanel() {
        uiTimer.stop();
        service.unregisterOwnUi(this);
        service.removeListener(this);
    }

    private JComponent buildToolbar() {
        JPanel toolbar = new JPanel(new FlowLayout(FlowLayout.LEFT, JBUI.scale(6), 0));
        toolbar.add(lockSearchBox);
        toolbar.add(reloadButton);
        toolbar.add(recordButton);
        return toolbar;
    }

    private JComponent buildFooter() {
        clockLabel.setFont(clockLabel.getFont().deriveFont(Font.BOLD, JBUI.scale(16f)));

        JPanel status = new JPanel(new FlowLayout(FlowLayout.LEFT, JBUI.scale(8), 0));
        status.add(clockLabel);
        status.add(clicksLabel);

        JPanel buttons = new JPanel(new FlowLayout(FlowLayout.RIGHT, JBUI.scale(4), 0));
        buttons.add(startButton);
        buttons.add(giveUpButton);

        JPanel controls = new JPanel(new BorderLayout());
        controls.add(status, BorderLayout.WEST);
        controls.add(buttons, BorderLayout.EAST);

        recordArea.setEditable(false);
        recordArea.setFont(new Font(Font.MONOSPACED, Font.PLAIN, JBUI.scale(11)));
        recordScroll.setVisible(false);

        JPanel footer = new JPanel(new BorderLayout(0, JBUI.scale(4)));
        footer.add(controls, BorderLayout.NORTH);
        footer.add(recordScroll, BorderLayout.CENTER);
        return footer;
    }

    // --------------------------------------------------------------- updating

    @Override
    public void onStateChanged() {
        if (!SwingUtilities.isEventDispatchThread()) {
            SwingUtilities.invokeLater(this::onStateChanged);
            return;
        }
        refreshChallenges();
        syncSelection();
        startButton.setEnabled(!service.isRunning() && service.getSelected() != null);
        giveUpButton.setEnabled(service.isRunning());
        refreshHud();
    }

    private void refreshChallenges() {
        List<Challenge> current = service.getChallenges();
        if (current.size() != challengeModel.size()) {
            challengeModel.clear();
            current.forEach(challengeModel::addElement);
        }
        // Best times and the active row change without model changes.
        challengeList.repaint();
    }

    private void syncSelection() {
        Challenge selected = service.getSelected();
        if (selected == challengeList.getSelectedValue()) {
            return;
        }
        syncingSelection = true;
        try {
            challengeList.setSelectedValue(selected, true);
        } finally {
            syncingSelection = false;
        }
    }

    private void refreshHud() {
        Challenge selected = service.getSelected();
        if (service.isRunning()) {
            clockLabel.setText(SpeedrunService.formatTime(service.elapsedMillis()));
            clicksLabel.setText(service.getClicks() + " clicks"
                    + (selected != null ? " \u00b7 par " + selected.par() : ""));
        } else {
            clockLabel.setText("00:00.0");
            clicksLabel.setText(selected != null ? "par " + selected.par() : "no challenges");
        }
        if (recordButton.isSelected()) {
            refreshRecorder();
        }
    }

    private void toggleRecorder(boolean on) {
        service.setRecording(on);
        recordScroll.setVisible(on);
        if (on) {
            lastRecordedText = "";
            refreshRecorder();
        }
        revalidate();
    }

    private void refreshRecorder() {
        String text = String.join("\n", service.getRecordedActions());
        if (!text.equals(lastRecordedText)) {
            lastRecordedText = text;
            recordArea.setText(text);
            recordArea.setCaretPosition(0);
        }
    }

    // ---------------------------------------------------------------- renderer

    /** One challenge row: title plus the best time (with checkmark) or the par. */
    private final class ChallengeRenderer extends JLabel implements ListCellRenderer<Challenge> {

        @Override
        public Component getListCellRendererComponent(JList<? extends Challenge> list,
                                                      Challenge challenge,
                                                      int index,
                                                      boolean isSelected,
                                                      boolean cellHasFocus) {
            SpeedrunService.Best best = service.bestTime(challenge.id);
            String detail = best != null
                    ? "\u2713 " + SpeedrunService.formatTime(best.millis()) + " \u00b7 " + best.clicks()
                    : "par " + challenge.par();
            setText("<html>" + SpeedrunService.escape(challenge.title)
                    + " <font color='gray'>" + SpeedrunService.escape(detail) + "</font></html>");
            setBorder(JBUI.Borders.empty(3, 6));
            setOpaque(true);
            setBackground(isSelected ? list.getSelectionBackground() : list.getBackground());
            setForeground(isSelected ? list.getSelectionForeground() : list.getForeground());
            return this;
        }
    }
}
