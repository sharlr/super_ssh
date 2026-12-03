"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Search, TerminalSquare, Copy, X, ChevronRight } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

const API=(process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000").replace(/\/$/,"");
type Props={host:{id:string;name:string;hostname:string;port:number};token:string;onClose:()=>void};
type PendingKey={hostId:string;keyId:string;fingerprint:string;algorithm:string};
type Snippet={title:string;description:string;command:string;category:string};
const SNIPPETS:Snippet[]=[
 {category:"System",title:"System information",description:"Kernel, OS and architecture details",command:"uname -a"},
 {category:"System",title:"OS release",description:"Distribution and version",command:"cat /etc/os-release"},
 {category:"System",title:"Hostname and uptime",description:"Machine name and uptime",command:"hostnamectl && uptime"},
 {category:"System",title:"CPU information",description:"Processor details",command:"lscpu"},
 {category:"System",title:"Memory usage",description:"RAM and swap usage",command:"free -h"},
 {category:"System",title:"Disk usage",description:"Filesystem capacity",command:"df -hT"},
 {category:"System",title:"Largest directories",description:"Top-level directory sizes",command:"sudo du -xhd1 / 2>/dev/null | sort -h"},
 {category:"Processes",title:"Process list",description:"Processes sorted by memory",command:"ps aux --sort=-%mem | head -20"},
 {category:"Processes",title:"Top processes",description:"Interactive process monitor",command:"top"},
 {category:"Network",title:"IP addresses",description:"Show network interfaces and addresses",command:"ip -br address"},
 {category:"Network",title:"Listening ports",description:"Show listening TCP and UDP sockets",command:"sudo ss -tulpn"},
 {category:"Network",title:"Routing table",description:"Display IPv4 routes",command:"ip route"},
 {category:"Network",title:"DNS lookup",description:"Resolve a hostname (replace example.com)",command:"getent hosts example.com"},
 {category:"Services",title:"Failed services",description:"List failed systemd units",command:"systemctl --failed"},
 {category:"Services",title:"Service status",description:"Check a service (replace nginx)",command:"systemctl status nginx"},
 {category:"Services",title:"Recent system logs",description:"Last 100 system journal entries",command:"sudo journalctl -n 100 --no-pager"},
 {category:"Docker",title:"Docker containers",description:"Running containers",command:"docker ps"},
 {category:"Docker",title:"All Docker containers",description:"Running and stopped containers",command:"docker ps -a"},
 {category:"Docker",title:"Docker disk usage",description:"Images, containers and volumes usage",command:"docker system df"},
 {category:"Files",title:"Current directory",description:"Print working directory",command:"pwd"},
 {category:"Files",title:"List files",description:"Detailed listing including hidden files",command:"ls -lah"},
 {category:"Files",title:"Find large files",description:"Files larger than 500 MB under current directory",command:"find . -type f -size +500M -printf '%s %p\\n' 2>/dev/null | sort -n"},
 {category:"Security",title:"Logged-in users",description:"Show active user sessions",command:"who"},
 {category:"Security",title:"Recent logins",description:"Recent login history",command:"last -n 20"},
 {category:"Security",title:"SSH service status",description:"Check SSH daemon status",command:"sudo systemctl status ssh"},
];
export default function TerminalPanel({host,token,onClose}:Props){
 const container=useRef<HTMLDivElement>(null);const socketRef=useRef<Socket|null>(null);const terminalRef=useRef<Terminal|null>(null);
 const [status,setStatus]=useState("Connecting…");const [error,setError]=useState("");const [pending,setPending]=useState<PendingKey|null>(null);const [trusting,setTrusting]=useState(false);
 const [snippetSearch,setSnippetSearch]=useState("");const [category,setCategory]=useState("All");const [copied,setCopied]=useState("");
 const categories=useMemo(()=>["All",...Array.from(new Set(SNIPPETS.map(s=>s.category)))],[]);
 const visibleSnippets=useMemo(()=>SNIPPETS.filter(s=>(category==="All"||s.category===category)&&(s.title+" "+s.description+" "+s.command+" "+s.category).toLowerCase().includes(snippetSearch.toLowerCase())),[category,snippetSearch]);
 useEffect(()=>{
  if(!container.current)return;
  const term=new Terminal({cursorBlink:true,convertEol:true,fontSize:13,fontFamily:"'Cascadia Code',Consolas,monospace",theme:{background:"#080d18",foreground:"#dce7f7",cursor:"#6bb6ff",selectionBackground:"#24476b"}});
  terminalRef.current=term;
  const fit=new FitAddon();term.loadAddon(fit);term.open(container.current);fit.fit();
  const socket=io(API+"/terminal",{auth:{token},transports:["websocket"]});socketRef.current=socket;
  socket.on("connect",()=>setStatus("Authenticating…"));
  socket.on("terminal:authenticated",()=>{setStatus("Starting SSH…");socket.emit("terminal:start",{hostId:host.id});});
  socket.on("terminal:ready",()=>{setStatus("Connected");term.focus();});
  socket.on("terminal:data",(data:string)=>term.write(data));
  socket.on("terminal:host-key-required",(key:PendingKey)=>{setPending(key);setStatus("Host key approval required");});
  socket.on("terminal:error",(e:{message:string})=>{setError(e.message);setStatus("Connection error");});
  socket.on("terminal:closed",()=>setStatus("Disconnected"));
  socket.on("disconnect",()=>setStatus("Disconnected"));
  const input=term.onData(data=>socket.emit("terminal:input",{data}));
  const resize=()=>{fit.fit();socket.emit("terminal:resize",{cols:term.cols,rows:term.rows});};
  window.addEventListener("resize",resize);
  return()=>{input.dispose();window.removeEventListener("resize",resize);socket.emit("terminal:stop");socket.disconnect();socketRef.current=null;terminalRef.current=null;term.dispose();};
 },[host.id,token]);
 function insertSnippet(command:string){socketRef.current?.emit("terminal:input",{data:command});terminalRef.current?.focus();setCopied(command);window.setTimeout(()=>setCopied(""),1800);}
 async function trustKey(){if(!pending)return;setTrusting(true);setError("");try{const res=await fetch(API+"/api/hosts/"+pending.hostId+"/host-keys/"+pending.keyId+"/trust",{method:"POST",headers:{Authorization:"Bearer "+token}});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.message||"Could not trust host key");setPending(null);setStatus("Retrying SSH connection…");socketRef.current?.emit("terminal:start",{hostId:host.id});}catch(e){setError(e instanceof Error?e.message:"Trust operation failed")}finally{setTrusting(false)}}
 return <div className="terminal-backdrop"><section className="terminal-window"><header className="terminal-header"><div><strong>{host.name}</strong><span>{host.hostname}:{host.port} · {status}</span></div><button onClick={onClose} className="icon-button" aria-label="Close terminal"><X size={18}/></button></header>
 {error&&<div className="terminal-error">{error}</div>}
 {pending&&<div className="hostkey-warning"><div><strong>Verify SSH server identity</strong><p>Fingerprint: <code>{pending.fingerprint}</code></p><small>Compare this fingerprint with a trusted value supplied by your server administrator before approving it.</small></div><button className="primary-button" disabled={trusting} onClick={trustKey}>{trusting?"Saving…":"Trust key and retry"}</button></div>}
 <div className="terminal-workspace"><div className="terminal-main"><div className="terminal-screen" ref={container}/><footer className="terminal-footer">SSH session runs on your API server. Close this window to terminate the connection.</footer></div>
 <aside className="snippet-sidebar"><div className="snippet-heading"><div><strong><TerminalSquare size={15}/> Command snippets</strong><small>{visibleSnippets.length} commands available</small></div></div>
 <div className="snippet-search"><Search size={15}/><input value={snippetSearch} onChange={e=>setSnippetSearch(e.target.value)} placeholder="Search snippets…"/></div>
 <div className="snippet-categories">{categories.map(c=><button key={c} className={category===c?"active":""} onClick={()=>setCategory(c)}>{c}</button>)}</div>
 <div className="snippet-list">{visibleSnippets.map((s,i)=><button className="snippet-item" key={s.category+s.title} onClick={()=>insertSnippet(s.command)} title="Insert command into terminal"><span className="snippet-item-top"><b>{s.title}</b><ChevronRight size={13}/></span><small>{s.description}</small><code>{s.command}</code></button>)}{visibleSnippets.length===0&&<p className="snippet-empty">No snippets match your search.</p>}</div>
 <div className="snippet-hint">{copied?"Command inserted into terminal input.": "Select a snippet to insert it at the terminal prompt. It will not execute until you press Enter."}</div></aside></div></section></div>;
}
