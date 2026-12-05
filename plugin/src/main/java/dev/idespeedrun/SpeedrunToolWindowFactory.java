package dev.idespeedrun;

import com.intellij.openapi.project.Project;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowFactory;
import com.intellij.ui.content.Content;
import com.intellij.ui.content.ContentFactory;
import org.jetbrains.annotations.NotNull;

/** Creates the right-hand "Speedrun" tool window. */
public final class SpeedrunToolWindowFactory implements ToolWindowFactory {

    @Override
    public void createToolWindowContent(@NotNull Project project, @NotNull ToolWindow toolWindow) {
        SpeedrunPanel panel = new SpeedrunPanel();
        Content content = ContentFactory.getInstance().createContent(panel, null, false);
        content.setDisposer(panel::disposePanel);
        toolWindow.getContentManager().addContent(content);
    }
}
