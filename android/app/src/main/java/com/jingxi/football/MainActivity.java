package com.jingxi.football;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * 竞析 · 安卓外壳
 * ---------------------------------------------------------------------------
 * 只做一层壳：加载线上站点，站点更新即 App 更新（数据天然实时同步）。
 * 壳里补的三件网页在 WebView 里做不到的事：
 *   1) <input type=file> 选图 —— 必须实现 onShowFileChooser，否则「选择截图」点了没反应；
 *   2) 导出 JSON / PNG（blob: 与 data: 下载）—— WebView 不认 a[download]，改成落盘到「下载」；
 *   3) 外链跳出（微博/合作方链接）—— 交给系统浏览器，别在壳里迷路。
 */
public class MainActivity extends Activity {

    /** 入口：**装在 App 里的本地页面**（assets/web）。界面不依赖任何域名，
     *  只有 api/*.json 这些数据才走网络，由 net.js 多源兜底。 */
    private static final String HOME = "file:///android_asset/web/index.html";
    private static final int REQ_FILE = 1001;

    private WebView web;
    private ProgressBar bar;
    private ValueCallback<Uri[]> fileCallback;
    private long lastBackAt = 0L;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);

        /* 状态栏 / 导航栏跟着站点深色顶栏走，避免出现一条突兀的白边 */
        getWindow().setStatusBarColor(Color.parseColor("#0b1220"));
        getWindow().setNavigationBarColor(Color.parseColor("#0b1220"));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b1220"));

        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setVisibility(View.GONE);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        bp.gravity = Gravity.TOP;
        root.addView(bar, bp);

        setContentView(root);
        tune(web.getSettings());
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                /* 本地离线页（file:///android_asset）必须留在壳里 */
                if ("file".equals(scheme) || "about".equals(scheme)) return false;
                String host = u.getHost() == null ? "" : u.getHost();
                /* 本站与识读后端：壳内打开；其它站点：系统浏览器 */
                if (host.endsWith("ayang8091.github.io") || host.endsWith(".workbuddy.host")) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignore) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                bar.setVisibility(View.GONE);
                v.evaluateJavascript(DOWNLOAD_SHIM, null);
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req != null && req.isForMainFrame()) {
                    bar.setVisibility(View.GONE);
                    v.loadUrl("file:///android_asset/offline.html");
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView v, int p) {
                if (p >= 100) { bar.setVisibility(View.GONE); return; }
                bar.setVisibility(View.VISIBLE);
                bar.setProgress(p);
            }

            /* 选图：截图预测清单的「选择截图」走这里 */
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType("image/*");
                    startActivityForResult(Intent.createChooser(pick, "选择截图"), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "没有可用的图片选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        web.addJavascriptInterface(new Bridge(), "Android");
        web.loadUrl(HOME);
    }

    /** WebView 的关键开关：按手机屏幕宽度渲染、不缩放、不跟随系统字号放大（否则排版会崩） */
    private void tune(WebSettings s) {
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setDefaultTextEncodingName("utf-8");
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        /* 页面全在 assets 里：必须允许 file:// 读取本地资源，
           并允许本地页直接取 https 数据（否则 WebView 会以跨域为由拦掉） */
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
    }

    private int dp(int v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        long now = System.currentTimeMillis();
        if (now - lastBackAt < 2000) { super.onBackPressed(); return; }
        lastBackAt = now;
        Toast.makeText(this, "再按一次退出", Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    /* ------------------------------------------------------------------ 导出落盘 */
    public class Bridge {
        /** 网页里的导出按钮最终把 blob/dataURL 转成 base64 交过来，这里写进系统「下载」目录 */
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String b64) {
            runOnUiThread(new Runnable() {
                public void run() {
                    String msg;
                    try {
                        byte[] raw = Base64.decode(b64, Base64.DEFAULT);
                        String safe = (name == null || name.length() == 0) ? "jingxi-export" : name;
                        saveToDownloads(safe, mime, raw);
                        msg = "已保存到「下载」：" + safe;
                    } catch (Exception e) {
                        msg = "保存失败：" + e.getMessage();
                    }
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    private void saveToDownloads(String name, String mime, byte[] data) throws Exception {
        String type = (mime == null || mime.length() == 0) ? "application/octet-stream" : mime;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, type);
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) throw new Exception("无法创建下载文件");
            OutputStream os = getContentResolver().openOutputStream(uri);
            os.write(data);
            os.close();
        } else {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, name);
            FileOutputStream fos = new FileOutputStream(f);
            fos.write(data);
            fos.close();
        }
    }

    /* 下载劫持：把 a[download] + blob:/data: 换成原生保存，WebView 本身不支持 */
    private static final String DOWNLOAD_SHIM =
            "(function(){if(window.__jxDl)return;window.__jxDl=1;" +
            "if(!window.Android||!window.Android.saveFile)return;" +
            "document.addEventListener('click',function(e){" +
            "var t=e.target;var a=null;" +
            "while(t&&t!==document){if(t.tagName==='A'&&t.hasAttribute&&t.hasAttribute('download')){a=t;break;}t=t.parentNode;}" +
            "if(!a)return;var href=a.getAttribute('href')||'';" +
            "if(!/^(blob:|data:)/.test(href))return;" +
            "e.preventDefault();e.stopPropagation();" +
            "var name=a.getAttribute('download')||'jingxi-export.bin';" +
            "fetch(href).then(function(r){return r.blob();}).then(function(b){" +
            "var fr=new FileReader();" +
            "fr.onload=function(){var s=String(fr.result);var i=s.indexOf(',');" +
            "Android.saveFile(name,b.type||'application/octet-stream',s.slice(i+1));};" +
            "fr.readAsDataURL(b);" +
            "}).catch(function(){Android.saveFile(name,'text/plain','');});" +
            "},true);})();";
}
