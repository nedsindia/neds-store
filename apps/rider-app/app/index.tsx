import React,{useEffect,useState} from "react";
import {Linking,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {router} from "expo-router";
import {api,getToken,clearToken} from "../src/api/client";

type Trip={id:string;order_id:string;status:string};
type Order={id:string;delivery_address:string;delivery_lat:number;delivery_lng:number;pickup?:{name?:string;address?:string;address_lat?:number;address_lng?:number};status:string;total:number;payment_method:string;delivery:Trip};
const locationNow=()=>new Promise<{lat:number;lng:number}>((resolve,reject)=>{
 if(!navigator.geolocation)return reject(Error("GPS unavailable. Open on HTTPS and enable location."));
 navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),()=>reject(Error("Allow location and check GPS, then retry.")),{enableHighAccuracy:true,maximumAge:0,timeout:12000})
});
export default function RiderHome(){
 const [name,setName]=useState(""),[trips,setTrips]=useState<Trip[]>([]),[order,setOrder]=useState<Order>();
 const [error,fail]=useState(""),[busy,lock]=useState(false),[otp,code]=useState(""),[cash,confirm]=useState(false);
 const [gps,track]=useState(false),[notice,note]=useState("");
 const signOut=async()=>{track(false);await clearToken();router.replace("/login")};
 async function load(){
  if(!await getToken()){router.replace("/login");return}
  const user=await api("/auth/me");if(user.role!=="rider")return signOut();
  setName(user.name);
  const r=await api<{items:Trip[]}>("/deliveries");
  setTrips(r.items.filter(t=>["assigned","rider_accepted","at_customer"].includes(t.status)));fail("");
 }
 async function open(id:string){setOrder(await api<Order>("/orders/"+id))}
 async function run(fn:()=>Promise<void>){lock(true);fail("");try{await fn()}catch(e:any){fail(e.message)}finally{lock(false)}}
 const id=order?.delivery?.id;
 useEffect(()=>{
  if(!id)load().catch(e=>fail(e.message));
  const timer=setInterval(()=>{if(!busy)(id&&order?open(order.id):load()).catch(e=>fail(e.message))},15000);
  return()=>clearInterval(timer)
 },[id,busy]);
 useEffect(()=>{
  if(!id||!gps||order?.status!=="out_for_delivery")return;
  let stopped=false,waiting=false;
  async function send(){
   if(waiting||stopped||document.hidden)return;
   waiting=true;
   try{
    const pos=await locationNow();if(stopped||document.hidden)return;
    const result=await api("/deliveries/"+id+"/location",{method:"POST",body:pos});
    if(!stopped)note((result.status==="at_customer"?"OTP available to customer":"GPS updated")+" · "+new Date().toLocaleTimeString())
   }catch(e:any){if(!stopped)note("Update failed · "+e.message)}
   finally{waiting=false}
  }
  send();const timer=setInterval(send,15000);document.addEventListener("visibilitychange",send);
  return()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",send)}
 },[id,gps,order?.status]);
 function back(){track(false);note("");code("");confirm(false);setOrder(undefined)}
 const btn=(t:string,f:()=>void,light=false)=><Pressable accessibilityRole="button" disabled={busy} onPress={f} style={[s.button,light&&{backgroundColor:"#fcebe3"}]}><Text style={{fontWeight:"700",color:light?"#923100":"white"}}>{t}</Text></Pressable>;
 const maps=(lat?:number,lng?:number)=>lat!=null&&lng!=null?btn("Navigate",()=>Linking.openURL("https://www.google.com/maps/dir/?api=1&destination="+lat+","+lng),true):null;
 function decide(decision:string){run(async()=>{await api("/deliveries/"+id+"/decision",{method:"POST",body:{decision}});if(decision==="accept"&&order)await open(order.id);else back()})}
 function deliver(){run(async()=>{
  if(!order||!/^\d{4}$/.test(otp))throw Error("Enter the four-digit OTP.");
  if(order.payment_method==="cod"&&!cash)throw Error("Collect and confirm the cash first.");
  const pos=await locationNow();
  await api("/deliveries/"+id+"/verify",{method:"POST",body:{code:otp,cash_collected:cash,rider_lat:pos.lat,rider_lng:pos.lng}});
  back();note("Delivery completed")
 })}
 return <ScrollView style={{backgroundColor:"#f7f4f1"}} contentContainerStyle={s.page}>
  <View style={[s.card,{backgroundColor:"#172a40"}]}><Text style={{color:"#ffc798",fontWeight:"800",letterSpacing:2}}>NEDS RIDER</Text>
  <Text style={{color:"white",fontSize:24,fontWeight:"800"}}>{name||"Delivery desk"}</Text></View>
  {!!error&&<Text style={{color:"#a0291d"}}>{error}</Text>}{!!notice&&<Text>{notice}</Text>}
  {!order?<><Text style={s.title}>Assigned deliveries · {trips.length}</Text>
  {trips.map(t=><View style={s.card} key={t.id}><Text style={s.title}>#{t.order_id.slice(0,8)}</Text>
   {btn(t.status==="assigned"?"View offer":"Continue delivery",()=>run(async()=>{note("");await open(t.order_id)}))}</View>)}
  {btn("Refresh",()=>run(load),true)}{btn("Sign out",signOut,true)}</>:
  <View style={s.card}><Text style={s.title}>#{order.id.slice(0,8)} · ₹{order.total}</Text>
   <Text style={s.tag}>PICKUP</Text><Text>{order.pickup?.name} {order.pickup?.address}</Text>
   {order.status!=="out_for_delivery"&&maps(order.pickup?.address_lat,order.pickup?.address_lng)}
   <Text style={s.tag}>DROP</Text><Text>{order.delivery_address}</Text>
   {order.delivery.status==="assigned"?<>{btn("Accept delivery",()=>decide("accept"))}{btn("Decline",()=>decide("decline"),true)}</>:
    order.status==="packed"?btn("Confirm pickup",()=>run(async()=>{await api("/orders/"+order.id+"/status",{method:"PATCH",body:{status:"out_for_delivery"}});await open(order.id)})):
    order.status==="out_for_delivery"?<>
     {maps(order.delivery_lat,order.delivery_lng)}
     <Text>Keep this screen visible to share GPS every 15 seconds. Return here after navigation.</Text>
     {btn(gps?"Pause GPS":"Start GPS",()=>{track(!gps);note("")},gps)}
     {order.payment_method==="cod"&&btn((cash?"✓ Collected ₹":"Confirm cash received ₹")+order.total,()=>confirm(!cash),!cash)}
     <TextInput style={s.input} placeholder="Delivery OTP" keyboardType="number-pad" value={otp} maxLength={4} onChangeText={code}/>
     {btn("Complete delivery",deliver)}
    </>:<Text>{order.status==="accepted"?"Waiting for the shop to pack this order":order.status}</Text>}
    {btn("Back to deliveries",back,true)}
  </View>}
 </ScrollView>
}
const s=StyleSheet.create({page:{padding:18,paddingTop:42,gap:14,width:"100%",maxWidth:640,alignSelf:"center"},card:{borderRadius:20,backgroundColor:"white",padding:20,gap:14},title:{fontSize:19,fontWeight:"800",color:"#172a40"},tag:{fontWeight:"800",letterSpacing:2,color:"#953c0c"},button:{borderRadius:12,padding:15,alignItems:"center",backgroundColor:"#ab3b0a"},input:{borderWidth:1,borderColor:"#cdc1b9",borderRadius:10,fontSize:20,padding:14}});
