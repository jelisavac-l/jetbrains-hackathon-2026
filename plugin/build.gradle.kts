plugins {
    java
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = "dev.idespeedrun"
version = "1.0-SNAPSHOT"

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

// Machine-specific path to a locally installed IDE (see gradle.properties).
// Overridable with -PlocalIde=...
val localIde = providers.gradleProperty("localIde")

dependencies {
    intellijPlatform {
        local(localIde.get())
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
}

tasks {
    compileJava {
        options.encoding = "UTF-8"
        // The local IDE may be compiled for a newer Java than our target;
        // --release 21 keeps the plugin loadable on sinceBuild 242 (JBR 21).
        options.release.set(21)
    }

    patchPluginXml {
        sinceBuild.set("242")
        // No untilBuild: depend only on stable platform APIs.
    }

    matching { it.name == "buildSearchableOptions" || it.name == "verifyPlugin" || it.name == "verifyPluginStructure" }
        .configureEach { enabled = false }
}
