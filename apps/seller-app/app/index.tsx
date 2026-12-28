import React,{useEffect,useState} from "react";
import {Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {router} from "expo-router";
import {api,getToken,clearToken} from "../src/api/client";

type Seller={id:string;role:string;name:string;shop_open?:boolean;address?:string};
type Product={id:string;name:string;price:number;stock:number;unit:string};
type Order={id:string;status:string;payment_method:string;subtotal:number;items:{name:string;qty:number}[]};
export default function SellerHome(){
 const [me,setMe]=useState<Seller>(),[orders,setOrders]=useState<Order[]>([]),[products,setProducts]=useState<Product[]>([]);
 const [catalog,tab]=useState(false),[error,fail]=useState(""),[busy,lock]=useState(false);
 const [editing,edit]=useState(""),[price,setPrice]=useState(""),[stock,setStock]=useState("");
 const [adding,add]=useState(false),[title,titleSet]=useState(""),[category,select]=useState("");
 const [categories,cats]=useState<{id:string;name:string}[]>([]),[address,setAddress]=useState("");
 const signOut=async()=>{await clearToken();router.replace("/login")};
 async function reload(){
   if(!await getToken()){router.replace("/login");return}
   const seller=await api<Seller>("/auth/me");
   if(seller.role!=="seller")return signOut();
   setMe(seller);
   const list=await api<{items:Order[]}>("/orders",{query:{limit:100}});
   setOrders(list.items.filter(o=>["placed","accepted","packed"].includes(o.status)));
   if(catalog)cats((await api("/categories",{query:{active:true}})).items);
   if(catalog)setProducts((await api<{items:Product[]}>("/products",{query:{seller_id:seller.id,limit:200}})).items);
   fail("");
 }
 useEffect(()=>{
   const load=()=>reload().catch(e=>fail(e.message));
   load();const timer=setInterval(()=>{if(!busy&&!catalog)load()},15000);return()=>clearInterval(timer)
 },[catalog]);
 async function patch(path:string,body:object,method="PATCH"){
   lock(true);try{await api(path,{method,body});edit("");add(false);titleSet("");await reload()}catch(e:any){fail(e.message)}finally{lock(false)}
 }
 const button=(t:string,f:()=>void,quiet=false)=><Pressable accessibilityRole="button" disabled={busy} onPress={f} style={[s.btn,quiet&&{backgroundColor:"#e5ecfa"}]}><Text style={{fontWeight:"700",color:quiet?"#184183":"white"}}>{t}</Text></Pressable>;
 return <ScrollView style={{backgroundColor:"#f2f5fb"}} contentContainerStyle={s.page}>
   <View style={[s.card,{backgroundColor:"#143770"}]}>
    <Text style={{color:"#bfd8ff",letterSpacing:2,fontWeight:"800"}}>NEDS SELLER</Text>
    <Text style={{color:"white",fontSize:26,fontWeight:"800"}}>{me?.name||"Store desk"}</Text>
    {me&&<View style={s.row}>
     <Text style={{color:"white"}}>{me.shop_open===false?"Closed":"Open for orders"}</Text>
     {button(me.shop_open===false?"Open shop":"Close shop",()=>patch("/seller/status",{shop_open:me.shop_open===false}),true)}
    </View>}
   </View>
   <View style={s.row}>{button("Orders · "+orders.length,()=>tab(false),catalog)}{button("Products",()=>tab(true),!catalog)}
   {button("Refresh",()=>reload().catch(e=>fail(e.message)),true)}</View>
   {catalog&&<View style={s.card}>
    <Text style={s.title}>Pickup address</Text>
    <Text>{me?.address||"Set this at your shop for nearby search and pickup."}</Text>
    <TextInput style={s.input} value={address} placeholder="Shop address" onChangeText={setAddress}/>
    {button("Save address with current GPS",()=>{
      if(!navigator.geolocation||address.trim().length<3)return fail("Enter the address and enable GPS.");
      navigator.geolocation.getCurrentPosition(p=>patch("/seller/pickup",{address,lat:p.coords.latitude,lng:p.coords.longitude},"PUT"),()=>fail("Location unavailable. Check GPS permissions."),{timeout:10000})
    },true)}
    {button(adding?"Cancel":"Add product",()=>{edit("");add(!adding);setPrice("");setStock("");select("")})}
    {adding&&<>
      <TextInput style={s.input} placeholder="Product name" value={title} onChangeText={titleSet}/>
      <Text>{categories.length?"Choose category":"Ask admin to activate a category first."}</Text>
      <View style={s.row}>{categories.map(c=><View key={c.id}>{button(c.name,()=>select(c.id),category!==c.id)}</View>)}</View>
      <TextInput style={s.input} placeholder="Price ₹" value={price} keyboardType="decimal-pad" onChangeText={setPrice}/>
      <TextInput style={s.input} placeholder="Stock" value={stock} keyboardType="numeric" onChangeText={setStock}/>
      {button("Publish product",()=>{
       if(!category||!title.trim()||!Number.isFinite(Number(price))||Number(price)<=0||!/^\d+$/.test(stock))return fail("Check product, category, price and stock.");
       patch("/products",{name:title.trim(),category_id:category,price:Number(price),stock:Number(stock),commission_percentage:0},"POST")
      })}
    </>}
   </View>}
   {!!error&&<Text style={{color:"#ac3030"}}>{error}</Text>}
   {me&&!(catalog?products:orders).length&&<View style={s.card}><Text>{catalog?"No products listed yet":"No open orders. This screen refreshes every 15 seconds."}</Text></View>}
   {catalog?products.map(p=><View key={p.id} style={s.card}>
    <Text style={s.title}>{p.name}</Text><Text>₹{p.price} · {p.stock} {p.unit} available</Text>
    {editing===p.id?<><Text>Price ₹</Text><TextInput style={s.input} value={price} keyboardType="decimal-pad" onChangeText={setPrice}/>
     <Text>Stock</Text><TextInput style={s.input} value={stock} keyboardType="numeric" onChangeText={setStock}/>
     {button("Save",()=>{
      if(!/^\d+(\.\d{1,2})?$/.test(price)||Number(price)<=0||!/^\d+$/.test(stock))return fail("Enter a positive price and whole stock units.");
      patch("/products/"+p.id,{price:Number(price),...(Number(stock)!==p.stock?{stock:Number(stock),expected_stock:p.stock}:{})})
     })}{button("Cancel",()=>edit(""),true)}</>:button("Edit price & stock",()=>{add(false);edit(p.id);setPrice(String(p.price));setStock(String(p.stock))},true)}
   </View>):orders.map(o=>{
    const update=(status:string)=>patch("/orders/"+o.id+"/status",{status});
    return <View key={o.id} style={s.card}>
     <View style={s.row}><Text style={s.title}>#{o.id.slice(0,8)}</Text><Text style={s.title}>₹{o.subtotal}</Text></View>
     {o.items.map((i,j)=><Text key={j}>{i.qty} × {i.name}</Text>)}
     <Text style={{color:"#445d88"}}>{o.status==="packed"?"Ready for pickup":o.status==="accepted"?"Preparing":"New order"} · {o.payment_method.toUpperCase()}</Text>
     {o.status==="placed"&&<View style={s.row}>{button("Accept order",()=>update("accepted"))}{o.payment_method==="cod"&&button("Reject order",()=>update("cancelled"),true)}</View>}
     {o.status==="accepted"&&button("Ready for pickup",()=>update("packed"))}
    </View>
   })}
   {button("Sign out",signOut,true)}
 </ScrollView>
}
const s=StyleSheet.create({page:{padding:16,paddingTop:42,gap:14,maxWidth:650,width:"100%",alignSelf:"center"},card:{backgroundColor:"white",padding:20,gap:12,borderRadius:18},title:{fontSize:19,fontWeight:"800",color:"#16366a"},row:{flexDirection:"row",gap:8,justifyContent:"space-between",alignItems:"center",flexWrap:"wrap"},btn:{padding:13,backgroundColor:"#1e4db7",borderRadius:12,alignItems:"center"},input:{borderWidth:1,borderColor:"#bccbe6",borderRadius:10,padding:12}});
