plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android") version "2.2.21"
}

android {
    namespace = "com.hashasis.assistant"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.hashasis.assistant"
        minSdk = 26
        targetSdk = 34
        versionCode = 5
        versionName = "1.2.0"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    signingConfigs {
        create("release") {
            val storePath = System.getenv("HASHASIS_STORE_FILE")
            if (!storePath.isNullOrBlank() && file(storePath).exists()) {
                storeFile = file(storePath)
                storeType = "PKCS12"
                storePassword = System.getenv("HASHASIS_STORE_PASSWORD")
                keyAlias = System.getenv("HASHASIS_KEY_ALIAS") ?: "hashasis"
                keyPassword = System.getenv("HASHASIS_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    // On-device AI (built into the APK, no API key / no internet needed).
    // CPU inference only; model file is fetched in CI into assets/model.task.
    implementation("com.google.ai.edge.litertlm:litertlm-android:0.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
