package br.com.decargo.controle;
import android.app.*;import android.os.*;import android.content.*;import android.database.Cursor;import android.database.sqlite.*;import android.net.Uri;import android.webkit.*;import android.widget.*;import java.io.*;import java.nio.charset.StandardCharsets;
public class MainActivity extends Activity {
 WebView web; Store store; ValueCallback<Uri[]> chooser; String pendingExport; static final int PICK=31,SAVE=32;
 static class Store extends SQLiteOpenHelper {
 Store(Context c){super(c,"decargo.sqlite",null,1);}
 public void onCreate(SQLiteDatabase d){d.execSQL("CREATE TABLE state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)");}
 public void onUpgrade(SQLiteDatabase d,int old,int next){}
 synchronized String load(int id){try(Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM state WHERE id=?",new String[]{String.valueOf(id)})){return c.moveToFirst()?c.getString(0):"";}}
 synchronized boolean save(int id,String s){try{ContentValues v=new ContentValues();v.put("id",id);v.put("payload",s);return getWritableDatabase().insertWithOnConflict("state",null,v,SQLiteDatabase.CONFLICT_REPLACE)!=-1;}catch(Exception e){return false;}}
 }
 @Override public void onCreate(Bundle b){super.onCreate(b);store=new Store(this);web=new WebView(this);setContentView(web);
 WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(true);s.setAllowContentAccess(true);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setBlockNetworkLoads(true);
 web.addJavascriptInterface(new Bridge(),"Android");web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}});
 web.setWebChromeClient(new WebChromeClient(){@Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams p){if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");try{startActivityForResult(i,PICK);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;}return true;}});
 web.loadUrl("file:///android_asset/index.html");
 }
 public class Bridge {
 @JavascriptInterface public String load(){return store.load(1);}
 @JavascriptInterface public boolean save(String payload){return store.save(1,payload);}
 @JavascriptInterface public String loadPrevious(){return store.load(2);}
 @JavascriptInterface public boolean savePrevious(String payload){return store.save(2,payload);}
 @JavascriptInterface public void copy(String text){runOnUiThread(()->{android.content.ClipboardManager c=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);c.setPrimaryClip(ClipData.newPlainText("DECARGO",text));});}
 @JavascriptInterface public void shareText(String text){runOnUiThread(()->{Intent i=new Intent(Intent.ACTION_SEND);i.setType("text/plain");i.putExtra(Intent.EXTRA_TEXT,text);startActivity(Intent.createChooser(i,"Compartilhar escala"));});}
 @JavascriptInterface public void exportFile(String name,String type,String text){runOnUiThread(()->{pendingExport=text;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(type.split(";")[0]);i.putExtra(Intent.EXTRA_TITLE,name);try{startActivityForResult(i,SAVE);}catch(Exception e){pendingExport=null;Toast.makeText(MainActivity.this,"Não foi possível abrir arquivos",Toast.LENGTH_LONG).show();}});}
 }
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==PICK&&chooser!=null){chooser.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);chooser=null;}if(request==SAVE){String text=pendingExport;pendingExport=null;if(result==RESULT_OK&&data!=null&&data.getData()!=null&&text!=null){try(OutputStream out=getContentResolver().openOutputStream(data.getData())){if(out==null)throw new IOException("Arquivo indisponível");out.write(text.getBytes(StandardCharsets.UTF_8));Toast.makeText(this,"Arquivo salvo",Toast.LENGTH_SHORT).show();}catch(Exception e){Toast.makeText(this,"Falha ao salvar arquivo",Toast.LENGTH_LONG).show();}}}}
 @Override public void onBackPressed(){web.evaluateJavascript("document.getElementById('dialog').innerHTML ? (closeSheet(),true) : false",v->{if(!"true".equals(v))super.onBackPressed();});}
}