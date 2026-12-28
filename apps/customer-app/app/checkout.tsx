import {useEffect,useCallback,useState} from "react";
import {ActivityIndicator,Alert,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {router,useFocusEffect} from "expo-router";
import {api,getToken} from "../src/api/client";
import {useCart} from "../src/context/CartContext";
type Address={id:string;name:string;mobile:string;line1:string;city:string;state:string;pincode:string;lat?:number|null;lng?:number|null;is_default?:boolean};
type Preview={subtotal:number;meets_minimum_order:boolean;minimum_order_amount:number;estimated_total?:number|null;delivery_breakdown?:{final_delivery_charge?:number;reject?:boolean;message?:string}};
const money=(n:number)=>`₹${Number(n||0).toLocaleString("en-IN")}`;
export default function Checkout(){
 const {items,clear}=useCart();
 const [addresses,list]=useState<Address[]>([]),[selected,select]=useState("");
 const [error,fail]=useState(""),[busy,lock]=useState(false),[loading,wait]=useState(true);
 const [preview,quote]=useState<Preview>();
 const address=addresses.find(a=>a.id===selected);
 useFocusEffect(useCallback(()=>{
   let alive=true;
   (async()=>{
    if(!await getToken()){router.replace('/login');return}
    const res=await api<{items:Address[]}>('/customer/addresses');
    if(!alive)return;
    list(res.items);select(old=>res.items.some(a=>a.id===old)?old:(res.items.find(a=>a.is_default)||res.items[0])?.id||"");
   })().catch(e=>alive&&fail(e.message)).finally(()=>alive&&wait(false));
   return()=>{alive=false};
 },[]));
 useEffect(()=>{
  let alive=true;quote(undefined);
  if(!address||!items.length)return;
  if(address.lat==null||address.lng==null){fail("Edit your address and add GPS coordinates.");return}
  fail("");
  api<Preview>('/checkout/preview',{method:'POST',body:{items:items.map(({product_id,qty})=>({product_id,qty})),customer_lat:address.lat,customer_lng:address.lng}})
   .then(q=>{if(alive)quote(q)}).catch(e=>alive&&fail(e.message));
  return()=>{alive=false};
 },[address,items]);
 const ready=!!address&&!!items.length&&preview?.meets_minimum_order&&!preview.delivery_breakdown?.reject&&preview.estimated_total!=null&&!busy;
 async function place(){
  if(!ready||!address)return;
  lock(true);fail("");
  try{
   const order=await api<{id:string}>('/orders',{method:'POST',body:{
     items:items.map(({product_id,qty})=>({product_id,qty})),
     delivery_address:[address.line1,address.city,address.state,address.pincode].join(", "),
     delivery_lat:address.lat,delivery_lng:address.lng,payment_method:"cod",expected_total:preview?.estimated_total
   }});
   clear();router.replace({pathname:"/orders/[id]",params:{id:order.id}})
  }catch(e:any){fail(e.message)}finally{lock(false)}
 }
 if(loading)return <ActivityIndicator/>;
 return <ScrollView style={s.page} contentContainerStyle={s.content}>
  <Pressable onPress={()=>router.back()}><Text>‹ Back to cart</Text></Pressable>
  <Text style={s.title}>Checkout</Text>
  <View style={s.card}><Text style={s.head}>Delivery address</Text>
  {addresses.map(a=><Pressable key={a.id} style={[s.address,a.id===selected&&s.selected]} onPress={()=>select(a.id)}>
    <Text style={{flex:1}}>{a.id===selected?"✓ ":""}{a.name} · {a.line1}, {a.city} {a.pincode}</Text></Pressable>)}
  <Pressable onPress={()=>router.push('/addresses')}><Text style={{color:"#087653",fontWeight:"700"}}>Add or edit address</Text></Pressable></View>
  <View style={s.card}><Text style={s.head}>Cash on delivery</Text>
   {items.map(i=><Text key={i.product_id}>{i.qty} × {i.name}</Text>)}
   {preview&&<><Text>Products · {money(preview.subtotal)}</Text>
   <Text>Delivery · {money(preview.delivery_breakdown?.final_delivery_charge||0)}</Text>
   {!preview.meets_minimum_order&&<Text>Minimum order {money(preview.minimum_order_amount)}</Text>}
   {preview.delivery_breakdown?.reject&&<Text>{preview.delivery_breakdown.message}</Text>}
   {preview.estimated_total!=null&&<Text style={s.head}>Total · {money(preview.estimated_total)}</Text>}</>}
  </View>
  {!!error&&<Text style={{color:"#a12727"}}>{error}</Text>}
  <Pressable disabled={!ready} onPress={place} style={[s.btn,!ready&&s.disabled]}><Text style={s.btnText}>{busy?"Placing order…":"Place COD order"}</Text></Pressable>
 </ScrollView>
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:'#f7f7f5'},content:{padding:18,gap:14},title:{fontSize:28,fontWeight:'900'},card:{backgroundColor:'#fff',borderWidth:1,borderColor:'#e5e5e5',borderRadius:12,padding:16,gap:10},head:{fontSize:17,fontWeight:'900'},address:{flexDirection:'row',gap:10,alignItems:'center',padding:12,borderWidth:1,borderColor:'#ddd',borderRadius:9},selected:{borderColor:'#72c957'},radio:{width:20,height:20,borderRadius:10,borderWidth:2,borderColor:'#aaa',alignItems:'center',justifyContent:'center'},dot:{width:10,height:10,borderRadius:5,backgroundColor:'#087653'},name:{fontWeight:'800'},row:{flexDirection:'row',justifyContent:'space-between',paddingVertical:5},btn:{backgroundColor:'#087653',padding:14,borderRadius:10,alignItems:'center',marginTop:8},disabled:{opacity:.5},btnText:{color:'white',fontWeight:'900'},alt:{padding:13,borderWidth:1,borderColor:'#ddd',borderRadius:9,alignItems:'center'},link:{fontWeight:'800',paddingVertical:6},error:{backgroundColor:'#feeceb',color:'#b42318',padding:10,borderRadius:8},center:{flex:1,alignItems:'center',justifyContent:'center'}});
