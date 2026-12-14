# R8 / ProGuard keep rules for C' Lifts Capacitor 9 release builds (.aab / .apk).
# Preserves Capacitor bridge reflection, first-party native plugins, and Health Connect metadata.

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Keep Capacitor bridge and all registered plugin classes + @PluginMethod targets
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Keep all first-party C' Lifts Android plugins, activities, and broadcast receivers
-keep class dev.ghostaistudio.clifts.** { *; }

# Keep Kotlin reflection/coroutine metadata and Health Connect client records
-keep class kotlin.Metadata { *; }
-keep class androidx.health.connect.client.** { *; }
-dontwarn kotlinx.coroutines.debug.**
