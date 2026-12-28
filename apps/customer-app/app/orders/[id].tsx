import {useEffect,useState} from "react";
import {Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {router,useLocalSearchParams} from "expo-router";
import {api} from "../../src/api/client";
type Details={order:{id:string;status:string;total:number;delivery_address:string;payment_method:string;items:{qty:number;name:string;price:number}[]};delivery?:{rider_name?:string;verification_code?:string};invoice?:{invoice_number?:string}};
const labels:Record<string,string>={placed:"Order received",accepted:"Preparing your order",packed:"Ready for pickup",out_for_delivery:"On the way",delivered:"Delivered",cancelled:"Cancelled"};
export default function OrderDetail(){
 const {id}=useLocalSearchParams<{id:string}>();
 const [data,set]=useState<Details>(),[error,fail]=useState(""),[requested,mark]=useState(false);
 useEffect(()=>{
  let active=true;
  async function refresh(){
   try{const d=await api<Details>("/customer/orders/"+id);if(active){set(d);fail("")}}
   catch(e:any){if(active)fail(e.message)}
  }
  refresh();const timer=setInterval(refresh,12000);
  return()=>{active=false;clearInterval(timer)}
 },[id]);
 async function cancel(){
  mark(true);
  try{await api("/cancellations",{method:"POST",body:{order_id:id,reason:"Customer requested cancellation"}})}
  catch(e:any){mark(false);fail(e.message)}
 }
 const o=data?.order,d=data?.delivery;
 return <ScrollView style={{backgroundColor:"#eef6f1"}} contentContainerStyle={{padding:18,paddingTop:40,gap:14}}>
   <Pressable onPress={()=>router.replace('/orders')}><Text style={s.link}>‹ All orders</Text></Pressable>
   {!!error&&<Text style={{color:"#a22424"}}>{error}</Text>}
   {o?<><View style={[s.card,{backgroundColor:"#0a513e"}]}>
    <Text style={{color:"#c4fadb"}}>NEDS SUPER STORE  ·  #{o.id.slice(0,8)}</Text>
    <Text style={{fontWeight:"800",fontSize:24,color:"white"}}>{labels[o.status]||o.status}</Text>
    {!!d?.rider_name&&<Text style={{color:"white"}}>Rider · {d.rider_name}</Text>}
   </View>
   {o.status==="out_for_delivery"&&d?.verification_code&&!error&&<View style={s.card}>
    <Text>Delivery OTP</Text><Text style={{fontSize:34,letterSpacing:6,fontWeight:"800"}}>{d.verification_code}</Text>
    <Text>Share only when your order arrives.</Text></View>}
   <View style={s.card}>{o.items.map((i,j)=><Text key={j}>{i.qty} × {i.name} · ₹{(i.price*i.qty).toFixed(2)}</Text>)}
    <Text style={{fontSize:19,fontWeight:"700"}}>₹{o.total} · {o.payment_method.toUpperCase()}</Text>
    <Text>{o.delivery_address}</Text>{data?.invoice&&<Text>Invoice {data.invoice.invoice_number}</Text>}
   </View>
   {["placed","accepted"].includes(o.status)&&<Pressable disabled={requested} onPress={cancel}><Text style={s.link}>{requested?"Cancellation requested":"Request cancellation"}</Text></Pressable>}
   <Pressable onPress={()=>router.replace('/')}><Text style={s.link}>Back to store</Text></Pressable></>:<Text>Checking order…</Text>}
 </ScrollView>
}
const s=StyleSheet.create({card:{gap:12,padding:21,borderRadius:18,backgroundColor:"white"},link:{paddingVertical:10,fontWeight:"700",color:"#096046"}});
