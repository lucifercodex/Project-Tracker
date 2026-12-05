package com.fiberops.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String PREFS = "fiberops_mobile";
    private static final String URL_KEY = "base_url";
    private WebView web;
    private ProgressBar progress;
    private SharedPreferences prefs;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-1, dp(3));
        root.addView(progress, p);
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setSupportZoom(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value); progress.setVisibility(value >= 100 ? View.GONE : View.VISIBLE);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, Bitmap favicon) { progress.setVisibility(View.VISIBLE); }
            @Override public void onPageFinished(WebView view, String url) { progress.setVisibility(View.GONE); }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = Uri.parse(baseUrl()).getHost();
                if ("https".equalsIgnoreCase(uri.getScheme()) && host != null && host.equalsIgnoreCase(uri.getHost())) return false;
                if ("https".equalsIgnoreCase(uri.getScheme()) || "mailto".equalsIgnoreCase(uri.getScheme()) || "tel".equalsIgnoreCase(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                    return true;
                }
                return true;
            }
        });
        String url = prefs.getString(URL_KEY, "");
        if (url == null || url.isEmpty()) showUrlDialog(); else loadApp();
    }
    private int dp(int value) { return (int)(value * getResources().getDisplayMetrics().density); }
    private String baseUrl() { return prefs.getString(URL_KEY, "https://fiberops.example.com"); }
    private void loadApp() { String url = baseUrl(); if (!url.startsWith("https://")) { Toast.makeText(this, "Use your secure HTTPS Render URL", Toast.LENGTH_LONG).show(); showUrlDialog(); return; } web.loadUrl(url); }
    private void showUrlDialog() {
        EditText input = new EditText(this); input.setSingleLine(true); input.setHint("https://your-fiberops-service.onrender.com"); input.setText(prefs.getString(URL_KEY, ""));
        new AlertDialog.Builder(this).setTitle("Connect FiberOps workspace").setMessage("Enter your deployed Render HTTPS address. This can be changed later from the app menu.").setView(input).setCancelable(false).setPositiveButton("Connect", (d,w) -> { String value=input.getText().toString().trim(); if (!value.startsWith("https://")) { Toast.makeText(this,"A valid HTTPS URL is required",Toast.LENGTH_LONG).show(); showUrlDialog(); return; } prefs.edit().putString(URL_KEY,value.replaceAll("/+$","")).apply(); loadApp(); }).show();
    }
    @Override public boolean onCreateOptionsMenu(Menu menu) { menu.add("Change workspace URL").setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER); menu.add("Reload FiberOps").setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER); return true; }
    @Override public boolean onOptionsItemSelected(MenuItem item) { if (item.getTitle().toString().contains("Change")) showUrlDialog(); else if (item.getTitle().toString().contains("Reload")) loadApp(); return true; }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { if (web != null) { web.stopLoading(); web.destroy(); } super.onDestroy(); }
}
