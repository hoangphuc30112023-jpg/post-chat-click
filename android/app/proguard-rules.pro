# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Keep Capacitor custom native plugins & annotated plugin methods under R8/ProGuard minifyEnabled true
-keep class com.postchatclick.app.OmniNativePlugin { *; }
-keepclassmembers class com.postchatclick.app.OmniNativePlugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
