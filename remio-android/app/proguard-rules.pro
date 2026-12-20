# App-specific R8 rules. Hilt, Compose, AppAuth, WorkManager, Firebase, Tink and UnifiedPush ship their own consumer rules;
# JNA and the UniFFI bindings are kept by core/consumer-rules.pro.

# Readable stack traces in Play Console (deobfuscated with the mapping file uploaded with the bundle).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Annotations only used at compile time by Tink and other libraries.
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
