# Applied to the app's R8 run. Libraries with their own rules (Room, Retrofit, OkHttp, kotlinx.serialization) need nothing here.

# JNA looks up native methods, Structure fields and callbacks by name through reflection.
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.** { public *; }
-dontwarn java.awt.**
-dontwarn com.sun.jna.**

# UniFFI bindings of the Yrs bridge (D-064): JNA binds the generated functions and structures by their names.
-keep class uniffi.** { *; }

# Serializable models: keep the generated serializers reachable from the companion objects.
-keepclassmembers @kotlinx.serialization.Serializable class cz.remio.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
