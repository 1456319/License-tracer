# The patch engine invokes the APK signer and DEX writer directly, and both are reached
# only through MethodTraceModule; keep their surface intact under release shrinking.
-keep class com.android.apksig.** { *; }
-dontwarn com.android.apksig.**
