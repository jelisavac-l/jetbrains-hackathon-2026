package dev.idespeedrun;

import com.intellij.openapi.actionSystem.ActionManager;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.AnActionResult;
import com.intellij.openapi.actionSystem.ex.AnActionListener;
import org.jetbrains.annotations.NotNull;

/**
 * Feeds every performed action into {@link SpeedrunService}: action goals,
 * the Search Everywhere penalty and the "Record action IDs" authoring log.
 */
public final class SpeedrunActionListener implements AnActionListener {

    @Override
    public void afterActionPerformed(@NotNull AnAction action,
                                     @NotNull AnActionEvent event,
                                     @NotNull AnActionResult result) {
        if (!result.isPerformed()) {
            return;
        }
        String id = ActionManager.getInstance().getId(action);
        String text = action.getTemplatePresentation().getText();
        SpeedrunService.getInstance().onActionPerformed(id, text);
    }
}
