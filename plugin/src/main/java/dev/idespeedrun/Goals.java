package dev.idespeedrun;

import com.intellij.ide.PowerSaveMode;
import com.intellij.ide.plugins.InstalledPluginsState;
import com.intellij.ide.plugins.PluginManagerCore;
import com.intellij.ide.ui.LafManager;
import com.intellij.ide.ui.UISettings;
import com.intellij.ide.util.PropertiesComponent;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.colors.EditorColorsManager;
import com.intellij.openapi.editor.colors.impl.AppEditorFontOptions;
import com.intellij.openapi.editor.ex.EditorSettingsExternalizable;
import com.intellij.openapi.extensions.PluginDescriptor;
import com.intellij.openapi.extensions.PluginId;
import com.intellij.openapi.keymap.Keymap;
import com.intellij.openapi.keymap.KeymapManager;
import com.intellij.openapi.util.registry.Registry;
import com.intellij.ui.JBColor;
import org.jetbrains.annotations.Nullable;

import java.lang.reflect.Method;
import java.util.List;
import java.util.MissingResourceException;

/**
 * Reads <b>real IDE state</b> to decide whether a goal is satisfied.
 * Getters whose names changed between IDE versions are called reflectively;
 * unknown or unreadable state is reported as "not satisfied".
 */
final class Goals {

    private static final Logger LOG = Logger.getInstance(Goals.class);

    /**
     * Registry-key candidates for local Full Line completion; the exact key varies
     * between builds, so we probe several and treat "unknown" as "not satisfied".
     */
    private static final List<String> INLINE_COMPLETION_REGISTRY_KEYS = List.of(
            "llm.full.line.completion.enabled",
            "completion.full.line.enabled",
            "editor.inline.completion.enabled");

    private Goals() {
    }

    /** Poll-based check for setting and plugin goals (action goals are event-driven). */
    static boolean isSatisfied(Challenge.Goal goal) {
        if (goal == null) {
            return false;
        }
        return switch (goal.type) {
            case "setting" -> settingSatisfied(goal.key, goal.expect, goal.value);
            case "plugin" -> pluginSatisfied(goal.ids, goal.nameContains);
            default -> false;
        };
    }

    /** Event-driven check for action goals, fed by {@link SpeedrunActionListener}. */
    static boolean matchesAction(Challenge.Goal goal, @Nullable String actionId, @Nullable String text) {
        if (goal == null || !"action".equals(goal.type)) {
            return false;
        }
        if (actionId != null && goal.ids != null && goal.ids.contains(actionId)) {
            return true;
        }
        if (text != null && goal.texts != null) {
            String lower = text.toLowerCase();
            for (String needle : goal.texts) {
                if (lower.contains(needle.toLowerCase())) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean settingSatisfied(@Nullable String key, @Nullable Boolean expect, @Nullable String value) {
        Object actual = readSetting(key);
        if (actual == null) {
            return false;
        }
        if (value != null) {
            return String.valueOf(actual).contains(value);
        }
        return expect != null && actual instanceof Boolean b && b == expect;
    }

    private static @Nullable Object readSetting(@Nullable String key) {
        if (key == null) {
            return null;
        }
        return switch (key) {
            case "editor.ligatures" -> ligaturesEnabled();
            case "editor.lineNumbers" -> EditorSettingsExternalizable.getInstance().isLineNumbersShown();
            case "editor.softWrap" -> EditorSettingsExternalizable.getInstance().isUseSoftWraps();
            case "editor.whitespace" -> whitespacesShown();
            case "editor.stickyLines" -> reflectBool(EditorSettingsExternalizable.getInstance(),
                    "areStickyLinesShown", "isStickyLinesShown");
            case "editor.inlineCompletion" -> inlineCompletionEnabled();
            case "ui.powerSave" -> PowerSaveMode.isEnabled();
            case "ui.compact" -> reflectBool(UISettings.getInstance(), "getCompactMode", "isCompactMode");
            case "ui.separateMainMenu" -> separateMainMenuActive();
            case "ui.lightTheme" -> lightThemeActive();
            case "ui.backgroundImage" -> backgroundImageSet();
            case "keymap" -> activeKeymapName();
            default -> {
                LOG.warn("Unknown setting key: " + key);
                yield null;
            }
        };
    }

    /**
     * Ligatures live in the app font preferences since the setting left
     * {@code EditorSettingsExternalizable}; the active color scheme may override them.
     */
    private static boolean ligaturesEnabled() {
        if (AppEditorFontOptions.getInstance().getFontPreferences().useLigatures()) {
            return true;
        }
        return EditorColorsManager.getInstance().getGlobalScheme().getFontPreferences().useLigatures();
    }

    /** The classic menu bar as a separate toolbar (getter names changed across versions). */
    private static @Nullable Boolean separateMainMenuActive() {
        UISettings settings = UISettings.getInstance();
        try {
            Object mode = settings.getClass().getMethod("getMainMenuDisplayMode").invoke(settings);
            return mode != null && "SEPARATE_TOOLBAR".equals(mode.toString());
        } catch (NoSuchMethodException e) {
            return reflectBool(settings, "getSeparateMainMenu", "isSeparateMainMenu");
        } catch (ReflectiveOperationException e) {
            LOG.warn("Cannot read main menu display mode", e);
            return null;
        }
    }

    /** Whitespace visibility is per editor: satisfied if any open editor shows it. */
    private static @Nullable Boolean whitespacesShown() {
        Editor[] editors = EditorFactory.getInstance().getAllEditors();
        if (editors.length == 0) {
            return null; // unknown: no editor open
        }
        for (Editor editor : editors) {
            if (editor.getSettings().isWhitespacesShown()) {
                return true;
            }
        }
        return false;
    }

    private static @Nullable Boolean inlineCompletionEnabled() {
        for (String registryKey : INLINE_COMPLETION_REGISTRY_KEYS) {
            try {
                return Registry.is(registryKey); // throws for unknown keys
            } catch (MissingResourceException ignored) {
                // try the next candidate
            }
        }
        LOG.warn("No known registry key for editor.inlineCompletion on this build");
        return null;
    }

    private static boolean lightThemeActive() {
        var theme = LafManager.getInstance().getCurrentUIThemeLookAndFeel();
        return theme != null ? !theme.isDark() : JBColor.isBright();
    }

    /** IdeBackgroundUtil stores the image spec in these PropertiesComponent keys. */
    private static boolean backgroundImageSet() {
        PropertiesComponent p = PropertiesComponent.getInstance();
        return p.getValue("idea.background.editor") != null
                || p.getValue("idea.background.frame") != null;
    }

    private static @Nullable String activeKeymapName() {
        KeymapManager manager = KeymapManager.getInstance();
        if (manager == null) {
            return null;
        }
        Keymap active = manager.getActiveKeymap();
        return active != null ? active.getName() : null;
    }

    private static boolean pluginSatisfied(@Nullable List<String> ids, @Nullable String nameContains) {
        if (ids != null) {
            for (String id : ids) {
                PluginId pluginId = PluginId.getId(id);
                PluginDescriptor descriptor = PluginManagerCore.getPlugin(pluginId);
                // wasInstalled also counts plugins installed this session, pending restart.
                if ((descriptor != null && descriptor.isEnabled())
                        || InstalledPluginsState.getInstance().wasInstalled(pluginId)) {
                    return true;
                }
            }
        }
        if (nameContains != null && !nameContains.isEmpty()) {
            String needle = nameContains.toLowerCase();
            for (PluginDescriptor descriptor : PluginManagerCore.getLoadedPlugins()) {
                String name = descriptor.getName();
                if (name != null && name.toLowerCase().contains(needle)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Calls the first no-arg boolean getter found on the target; null when none exists. */
    private static @Nullable Boolean reflectBool(Object target, String... methodNames) {
        for (String name : methodNames) {
            try {
                Method method = target.getClass().getMethod(name);
                return (Boolean) method.invoke(target);
            } catch (NoSuchMethodException ignored) {
                // try the next candidate
            } catch (ReflectiveOperationException e) {
                LOG.warn("Cannot call " + name + " on " + target.getClass().getName(), e);
                return null;
            }
        }
        LOG.warn("No known getter " + String.join("/", methodNames) + " on " + target.getClass().getName());
        return null;
    }
}
