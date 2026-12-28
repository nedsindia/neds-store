import {useEffect,useState} from "react";
import {ActivityIndicator,Image,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {router} from "expo-router";
import {api,getToken} from "../src/api/client";
import {useCart} from "../src/context/CartContext";

type Product={id:string;name:string;price:number;image_base64?:string};
type Store={id:string;name:string;distance:number};
export default function Home(){
 const [products,set]=useState<Product[]>([]),[stores,nearby]=useState<Store[]>([]);
 const [message,note]=useState(""),[loading,wait]=useState(true),[logged,auth]=useState(false);
 const {items}=useCart();
 useEffect(()=>{getToken().then(t=>auth(!!t));api<{items:Product[]}>("/public/products",{query:{limit:16}})
  .then(r=>set(r.items)).catch(()=>note("कनेक्शन जाँचें और फिर कोशिश करें।")).finally(()=>wait(false))},[]);
 function locate(){
  if(!navigator.geolocation)return note("GPS उपलब्ध नहीं है। पता चुनें।");
  note("नज़दीकी दुकानें खोज रहे हैं…");
  navigator.geolocation.getCurrentPosition(async p=>{
   try{
    const list=await api<{items:Store[]}>("/public/nearby",{query:{lat:p.coords.latitude,lng:p.coords.longitude}});
    nearby(list.items);note(list.items.length?"आपके पास खुली दुकानें":"इस लोकेशन पर अभी कोई खुली दुकान नहीं मिली।")
   }catch{note("दुकानें लोड नहीं हुईं। दोबारा कोशिश करें।")}
  },()=>note("GPS की अनुमति दें या पता चुनें।"),{timeout:10000})
 }
 return <ScrollView style={{backgroundColor:"#f7f9f4"}} contentContainerStyle={s.page}>
  <View style={s.row}>
   <Text style={{fontWeight:"900",fontSize:19,color:"#074b39"}}>NEDS Super Store</Text>
   <Pressable onPress={()=>logged?router.push("/profile"):router.push("/login")}><Text style={s.link}>{logged?"Account":"Login / Register"}</Text></Pressable>
  </View>
  <View style={s.hero}>
   <Text style={{color:"#d2ff98",fontWeight:"800",letterSpacing:1}}>LOCAL SHOPPING</Text>
   <Text style={{fontSize:26,fontWeight:"900",color:"white"}}>आपकी गली की दुकानें,{"\n"}अब आपके फ़ोन पर।</Text>
   <Pressable onPress={()=>router.push("/products")} style={{backgroundColor:"white",padding:14,borderRadius:14}}>
    <Text style={{color:"#42665a"}}>⌕   सामान खोजें  ·  Search products</Text>
   </Pressable>
   <View style={s.row}><Pressable onPress={locate}><Text style={s.light}>◎  Use GPS</Text></Pressable>
    <Pressable onPress={()=>router.push("/addresses")}><Text style={s.light}>Delivery address ›</Text></Pressable></View>
  </View>
  {!!message&&<Text>{message}</Text>}
  {stores.map(shop=><Pressable key={shop.id} style={[s.tile,s.row]} onPress={()=>router.push({pathname:"/products",params:{seller_id:shop.id}})}>
    <Text style={s.link}>{shop.name}</Text><Text>{shop.distance} km ›</Text></Pressable>)}
  <View style={s.row}>
   <Pressable style={[s.tile,{flex:1}]} onPress={()=>router.push("/orders")}><Text style={s.link}>मेरे Orders ›</Text></Pressable>
   <Pressable style={[s.tile,{flex:1}]} onPress={()=>router.push("/cart")}><Text style={s.link}>Cart · {items.reduce((n,i)=>n+i.qty,0)} ›</Text></Pressable>
  </View>
  <View style={s.row}><Text style={{fontWeight:"900",fontSize:19}}>आज की खरीदारी</Text><Pressable onPress={()=>router.push("/products")}><Text style={s.link}>See all ›</Text></Pressable></View>
  {loading?<ActivityIndicator/>:!products.length?<Text>अभी सामान उपलब्ध नहीं है।</Text>:<View style={[s.row,{flexWrap:"wrap",alignItems:"stretch"}]}>
   {products.map(p=><Pressable key={p.id} style={[s.tile,{width:"48%",gap:8}]} onPress={()=>router.push({pathname:"/product/[id]",params:{id:p.id}})}>
    {p.image_base64?<Image resizeMode="contain" style={{height:100}} source={{uri:p.image_base64.startsWith("data:")?p.image_base64:"data:image/jpeg;base64,"+p.image_base64}}/>:
     <View style={{padding:18,backgroundColor:"#ecf4e5",borderRadius:14}}><Text style={{textAlign:"center",fontSize:30,color:"#447451",fontWeight:"900"}}>{p.name.slice(0,1)}</Text></View>}
    <Text style={{fontWeight:"700"}}>{p.name}</Text><Text style={s.link}>₹{p.price.toLocaleString("en-IN")}  ›</Text>
   </Pressable>)}
  </View>}
  <Text style={{color:"#546c64",textAlign:"center"}}>Learn • Grow • Succeed</Text>
 </ScrollView>
}
const s=StyleSheet.create({page:{padding:16,paddingTop:36,gap:16,maxWidth:680,width:"100%",alignSelf:"center"},hero:{backgroundColor:"#07533f",padding:20,gap:16,borderRadius:22},row:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8},tile:{backgroundColor:"white",borderRadius:16,padding:14,borderWidth:1,borderColor:"#dfeae0"},link:{color:"#086448",fontWeight:"800",paddingVertical:5},light:{color:"white",fontWeight:"700",paddingVertical:4}});
