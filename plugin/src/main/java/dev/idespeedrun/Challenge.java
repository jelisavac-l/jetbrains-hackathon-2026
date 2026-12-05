package dev.idespeedrun;

import java.util.List;

/**
 * One speedrun challenge, deserialized from {@code speedrun/challenges.json}.
 * Field names must stay in sync with the JSON format shared with the web game.
 */
public final class Challenge {

    public String id = "";
    public String title = "";
    /** Fastest known route through the UI; its length is the click par. */
    public List<String> route = List.of();
    /** "Did you know" fact shown after a won or abandoned run. */
    public String fact = "";
    public Goal goal = new Goal();

    /** Click par: the number of steps of the fastest route. */
    public int par() {
        return route.size();
    }

    public String routeText() {
        return String.join(" › ", route);
    }

    @Override
    public String toString() {
        return title;
    }

    /** How the goal is detected from real IDE state. */
    public static final class Goal {
        /** setting | action | plugin */
        public String type = "";

        /** setting: well-known key, see {@link Goals}. */
        public String key;
        /** setting: expected boolean value (exclusive with {@link #value}). */
        public Boolean expect;
        /** setting: substring the stringified value must contain. */
        public String value;

        /** action: action IDs that satisfy the goal. */
        public List<String> ids = List.of();
        /** action: fallback — template text of the action must contain one of these. */
        public List<String> texts = List.of();

        /** plugin: fallback — installed plugin name must contain this. */
        public String nameContains;
    }
}
