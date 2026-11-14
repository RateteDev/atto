pluginManagement {
    val kotlinVersion = "2.2.20"
    plugins {
        id("org.jetbrains.kotlin.android") version kotlinVersion
    }
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "itoguchi-android"
include(":app")
