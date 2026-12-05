package dev.idespeedrun;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import com.intellij.openapi.diagnostic.Logger;

import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * Loads the challenge list. {@code ~/ide-speedrun/challenges.json}, if present,
 * overrides the copy bundled in the plugin; "Reload challenges" re-reads it.
 */
final class Challenges {

    private static final Logger LOG = Logger.getInstance(Challenges.class);
    private static final String BUNDLED_RESOURCE = "/speedrun/challenges.json";
    private static final Type LIST_TYPE = new TypeToken<List<Challenge>>() { }.getType();

    private Challenges() {
    }

    static Path overridePath() {
        return Path.of(System.getProperty("user.home"), "ide-speedrun", "challenges.json");
    }

    static List<Challenge> load() {
        Path override = overridePath();
        if (Files.isRegularFile(override)) {
            try {
                List<Challenge> list = parse(Files.readString(override));
                LOG.info("Loaded " + list.size() + " challenges from " + override);
                return list;
            } catch (Exception e) {
                LOG.warn("Cannot read " + override + ", falling back to bundled challenges", e);
            }
        }
        return parse(readBundled());
    }

    private static List<Challenge> parse(String json) {
        List<Challenge> list = new Gson().fromJson(json, LIST_TYPE);
        return list != null ? list : List.of();
    }

    private static String readBundled() {
        try (InputStream in = Challenges.class.getResourceAsStream(BUNDLED_RESOURCE)) {
            if (in == null) {
                LOG.warn("Missing bundled resource " + BUNDLED_RESOURCE);
                return "[]";
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOG.warn("Cannot read bundled challenges", e);
            return "[]";
        }
    }
}
