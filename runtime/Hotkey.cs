// Local Windows host for an EDA-only shortcut. It only talks to the bundled inference process over stdio.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Reflection;
[assembly: AssemblyTitle("PCB 小模型")]
[assembly: AssemblyProduct("PCB Qwen3")]
[assembly: AssemblyVersion("1.0.0.0")]
sealed class Entry {
 [STAThread] public static int Main(string[] args){
  Application.EnableVisualStyles();
  Application.SetCompatibleTextRenderingDefault(false);
  if(args.Length==1&&args[0]=="--quit"){
   try{using(var ev=System.Threading.EventWaitHandle.OpenExisting(@"Local\PCB_Qwen3_Stop_09A3F2"))ev.Set();}catch(System.Threading.WaitHandleCannotBeOpenedException){}
   return 0;
  }
  bool own;
  using(var once=new System.Threading.Mutex(true,@"Local\PCB_Qwen3_EDA_09A3F2",out own)){
   if(!own){MessageBox.Show("模型已在运行。请在嘉立创EDA专业版选中走线，按 Ctrl + Alt + J 提问。\n也可以双击系统托盘里的绿色图标。","PCB 小模型");return 0;}
   try{using(var ctx=new Host()){Application.Run(ctx);}return 0;}
   catch(Exception e){MessageBox.Show(e.Message,"PCB 小模型",MessageBoxButtons.OK,MessageBoxIcon.Warning);return 1;}
  }
 }
}
sealed class Listener:NativeWindow,IDisposable{
 [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr wnd,int id,uint modifiers,uint key);
 [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr wnd,int id);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr wnd,StringBuilder b,int n);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr wnd,out uint pid);
 const int ID=3019;
 bool registered=false;
 public Action<string> Ask;
 public Action Clash;
 bool notified=false;
 public Listener(){CreateHandle(new CreateParams());}
 public static string Active(){
  try{
   var w=GetForegroundWindow();uint pid;GetWindowThreadProcessId(w,out pid);
   using(var p=Process.GetProcessById((int)pid)){
    if(!p.ProcessName.Equals("lceda-pro",StringComparison.OrdinalIgnoreCase))return null;
   }
   var title=new StringBuilder(512);GetWindowText(w,title,title.Capacity);
   return title.ToString();
  }catch{return null;}
 }
 public void Check(){
  bool inside=Active()!=null;
  if(inside&&!registered){
   registered=RegisterHotKey(Handle,ID,0x4003,0x4A);
   if(!registered&&!notified&&Clash!=null){notified=true;Clash();}
  }else if(!inside&&registered){UnregisterHotKey(Handle,ID);registered=false;}
 }
 protected override void WndProc(ref Message m){
  if(m.Msg==0x0312&&m.WParam.ToInt32()==ID){var s=Active();if(s!=null&&Ask!=null)Ask(s);}
  base.WndProc(ref m);
 }
 public void Dispose(){if(registered)UnregisterHotKey(Handle,ID);DestroyHandle();}
}
sealed class Host:ApplicationContext{
 [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
 readonly System.Threading.EventWaitHandle stopSignal=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,@"Local\PCB_Qwen3_Stop_09A3F2");
 readonly Control ui=new Control();
 readonly NotifyIcon tray=new NotifyIcon();
 readonly Listener listener=new Listener();
 readonly Timer watch=new Timer();
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 readonly Process worker=new Process();
 readonly ToolStripMenuItem state=new ToolStripMenuItem("正在载入本机模型");
 bool quitting=false,busy=false;
 string mode="本机";
 DateTime lastAsk=DateTime.MinValue;
 static Icon Symbol(){
  using(var b=new Bitmap(64,64))using(var g=Graphics.FromImage(b)){
   g.SmoothingMode=SmoothingMode.AntiAlias;
   using(var bg=new SolidBrush(Color.FromArgb(7,115,103)))g.FillEllipse(bg,1,1,62,62);
   using(var pen=new Pen(Color.White,6)){g.DrawLines(pen,new[]{new Point(16,43),new Point(26,43),new Point(39,20),new Point(49,20)});}
   g.FillEllipse(Brushes.White,10,36,14,14);g.FillEllipse(Brushes.White,41,13,14,14);
   var h=b.GetHicon();var icon=(Icon)Icon.FromHandle(h).Clone();DestroyIcon(h);return icon;
  }
 }
 public Host(){
  string root=AppDomain.CurrentDomain.BaseDirectory;
  string rt=Path.Combine(root,"runtime");
  if(!File.Exists(Path.Combine(rt,"node.exe"))||!File.Exists(Path.Combine(rt,"service.mjs")))throw new Exception("请保留本程序旁的 runtime 和 model 目录。");
  var handle=ui.Handle;
  tray.Icon=Symbol();tray.Text="PCB 小模型 · Ctrl + Alt + J";
  var cm=new ContextMenuStrip();
  state.Enabled=false;cm.Items.Add(state);cm.Items.Add(new ToolStripSeparator());
  cm.Items.Add("询问选中走线    Ctrl + Alt + J",null,delegate{Request("");});
  cm.Items.Add("取消本次提问",null,delegate{Send(new{op="cancel"});});
  cm.Items.Add("清空对话",null,delegate{Send(new{op="reset"});});
  cm.Items.Add(new ToolStripSeparator());
  cm.Items.Add("退出并释放模型",null,delegate{ExitThread();});
  tray.ContextMenuStrip=cm;tray.DoubleClick+=delegate{Request("");};tray.Visible=true;
  listener.Ask=Request;
  listener.Clash=delegate{Tip("快捷键已被占用。请双击托盘图标提问。");};
  watch.Interval=260;watch.Tick+=delegate{if(stopSignal.WaitOne(0)){ExitThread();return;}listener.Check();};watch.Start();listener.Check();
  var psi=worker.StartInfo;
  psi.FileName=Path.Combine(rt,"node.exe");
  psi.Arguments="service.mjs";
  psi.WorkingDirectory=rt;
  psi.UseShellExecute=false;psi.CreateNoWindow=true;psi.RedirectStandardInput=true;
  psi.RedirectStandardOutput=true;psi.RedirectStandardError=true;
  psi.StandardOutputEncoding=new UTF8Encoding(false);psi.StandardErrorEncoding=new UTF8Encoding(false);
  psi.EnvironmentVariables.Remove("NODE_OPTIONS");
  worker.OutputDataReceived+=delegate(object s,DataReceivedEventArgs e){if(e.Data!=null)Post(()=>Read(e.Data));};
  worker.ErrorDataReceived+=delegate{};
  worker.EnableRaisingEvents=true;
  worker.Exited+=delegate{Post(delegate{if(!quitting){MessageBox.Show("本机推理进程已停止。请检查可用内存，重新启动模型。","PCB 小模型");ExitThread();}});};
  worker.Start();worker.BeginOutputReadLine();worker.BeginErrorReadLine();
  Tip("在嘉立创EDA专业版选中走线，按 Ctrl + Alt + J 提问。\n右键绿色图标可退出。");
 }
 void Post(Action a){try{if(!quitting&&ui.IsHandleCreated)ui.BeginInvoke(a);}catch(InvalidOperationException){}}
 void Tip(string s){if(!quitting)tray.ShowBalloonTip(4800,"PCB 小模型",s,ToolTipIcon.Info);}
 void Send(object o){
  if(quitting)return;
  try{
   var bytes=Encoding.UTF8.GetBytes(json.Serialize(o)+"\n");
   worker.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
   worker.StandardInput.BaseStream.Flush();
  }catch{busy=false;Tip("模型进程没有响应。请退出后重启。");}
 }
 void Request(string title){
  if(busy){
   if((DateTime.UtcNow-lastAsk).TotalSeconds<2)return;
   if(MessageBox.Show("上一次提问还在等待。若已关闭输入框，是否结束等待并重新提问？","PCB 小模型",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
   Send(new{op="cancel"});
  }
  lastAsk=DateTime.UtcNow;busy=true;state.Text="正在读取 EDA 选区";Send(new{op="ask",title=title});
 }
 void Read(string raw){
  try{
   var r=json.Deserialize<Dictionary<string,object>>(raw);
   if(!r.ContainsKey("event"))return;
   string k=Convert.ToString(r["event"]);
   if(k=="ready"){mode=Convert.ToString(r["device"]).ToUpperInvariant();if(!busy)state.Text=mode+" · 可提问";}
   if(k=="idle"){busy=false;state.Text=mode+" · 可提问";}
   if(k=="phase"){state.Text=Convert.ToString(r["message"]);}
   if(k=="message"){Tip(Convert.ToString(r["message"]));}
   if(k=="choose"){var rows=(System.Collections.ArrayList)r["entries"];Pick(rows);}
  }catch(Exception){busy=false;Tip("请重新选择一个 PCB 文档再提问。");}
 }
 void Pick(System.Collections.ArrayList entries){
  using(var dlg=new Form())using(var list=new ListBox())using(var ok=new Button()){
   dlg.Text="选择嘉立创EDA窗口";dlg.StartPosition=FormStartPosition.CenterScreen;
   dlg.Width=540;dlg.Height=240;dlg.TopMost=true;dlg.MinimizeBox=false;dlg.MaximizeBox=false;
   dlg.Font=new Font("Microsoft YaHei UI",10);
   list.Dock=DockStyle.Fill;
   foreach(Dictionary<string,object> entry in entries)list.Items.Add(entry["title"]+"   "+entry["file"]);
   ok.Text="提问";ok.Dock=DockStyle.Bottom;ok.Height=38;ok.DialogResult=DialogResult.OK;
   list.DoubleClick+=delegate{dlg.DialogResult=DialogResult.OK;};
   dlg.Controls.Add(list);dlg.Controls.Add(ok);dlg.AcceptButton=ok;
   if(dlg.ShowDialog()==DialogResult.OK&&list.SelectedIndex>=0){
    var item=(Dictionary<string,object>)entries[list.SelectedIndex];
    busy=true;lastAsk=DateTime.UtcNow;Send(new{op="ask",id=item["id"]});
   }else busy=false;
  }
 }
 protected override void ExitThreadCore(){
  if(quitting)return;
  Send(new{op="quit"});quitting=true;
  tray.Visible=false;watch.Stop();listener.Dispose();
  try{worker.StandardInput.Close();if(!worker.WaitForExit(3500))worker.Kill();}catch{}
  worker.Dispose();tray.Icon.Dispose();tray.Dispose();watch.Dispose();stopSignal.Dispose();ui.Dispose();base.ExitThreadCore();
 }
}
