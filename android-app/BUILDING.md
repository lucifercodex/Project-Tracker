# FiberOps Android wrapper

This Android Studio project is a thin WebView client for the deployed FiberOps web app. It does not contain a second copy of the web app or credentials. On first launch, enter your Render HTTPS URL; change it later from the app overflow menu.

## Build APK
1. Install Android Studio (latest stable), Android SDK Platform 35, and JDK 17.
2. Open this `android-app` folder in Android Studio and allow Gradle sync.
3. Run on a device/emulator, or choose **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. Debug APK output: `app/build/outputs/apk/debug/app-debug.apk`. For production, create a signed release using **Build > Generate Signed Bundle / APK**.

## Update behavior
Normal FiberOps web changes deployed to Render appear in this app automatically because it loads the same live HTTPS site. You do not need to rebuild the APK for normal UI, workflow, chart, or API updates. Rebuild only when changing native Android wrapper code, app icon/name, native permissions, offline behavior, push notifications, or target SDK.

## Security notes
- HTTPS only; cleartext HTTP is disabled.
- WebView file/content access is disabled.
- Cookies and DOM storage are enabled for authenticated sessions.
- External HTTPS/mailto/tel links are handed to Android.
- Set the actual Render URL on first launch; it is intentionally not guessed or hardcoded.
