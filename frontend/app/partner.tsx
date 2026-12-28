import React, {useCallback, useEffect, useState} from "react";
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from "react-native";
import {useRouter} from "expo-router";
import {useAuth} from "@/src/context/AuthContext";
import {api} from "@/src/api/client";

type Terms = {joining_fee:number; monthly_fee:number; platform_share:number};
type Member = {id:string; role:string; name:string; active:boolean; approval?:string};
type Partner = {id:string; name:string; city:string; state:string; terms:Terms; active:boolean};
type Order = {id:string; total:number; status:string; assignable?:string};
type Overview = {city:string; state:string; members:Member[]; orders:Order[]; live_count:number; terms:Terms};
const blank = {city:"",state:"",name:"",mobile:"",password:"",joining_fee:"25000",monthly_fee:"2000",platform_share:"50"};
const money = (amount:number) => "₹"+amount.toLocaleString("en-IN");

export default function PartnerScreen() {
  const {user,login,logout,loading} = useAuth();
  const router = useRouter();
  const [partners,setPartners] = useState<Partner[]>([]);
  const [data,setData] = useState<Overview>();
  const [form,set] = useState(blank);
  const [editing,edit] = useState("");
  const [role,setRole] = useState("seller");
  const [visible,show] = useState(false);
  const [error,report] = useState("");
  const [busy,lock] = useState(false);
  const [assignment,choose] = useState("");
  const admin = user?.role==="super_admin";
  const partner = user?.role==="city_partner";
  const refresh = useCallback(async()=>{
    if(admin) setPartners((await api<{items:Partner[]}>("/platform/partners")).items);
    if(partner) setData(await api<Overview>("/partner/overview"));
  },[admin,partner,user?.id]);
  useEffect(()=>{
    if(!user) {setData(undefined); setPartners([]); return;}
    refresh().catch(e=>report(e.message));
  },[refresh,user]);
  const reset=()=>{set(blank);edit("");show(false);choose("");};
  async function run(fn:()=>Promise<unknown>,reload=true) {
    if(busy)return;
    lock(true);report("");
    try {await fn(); if(reload)await refresh();}
    catch(e:any){report(e?.message||"Please try again");}
    finally{lock(false);}
  }
  const action=(title:string,handle:()=>void,light=false)=>
    <Pressable accessibilityRole="button" disabled={busy} onPress={handle} style={[s.btn,light&&s.light,busy&&{opacity:0.5}]}>
      <Text style={{fontWeight:"700",color:light?"#12574c":"white"}}>{title}</Text>
    </Pressable>;
  const field=(key:keyof typeof blank,label:string,numeric=false)=>
    <View style={{flexGrow:1,minWidth:140,gap:5}}>
      <Text style={s.label}>{label}</Text>
      <TextInput accessibilityLabel={label} style={s.input} value={form[key]} editable={!busy}
        autoCapitalize="none" secureTextEntry={key==="password"&&!visible}
        keyboardType={numeric?"numeric":"default"} onChangeText={value=>set(f=>({...f,[key]:value}))}/>
    </View>;
  const submit=()=>run(async()=>{
    if(!editing&&(!/^[6-9]\d{9}$/.test(form.mobile)||form.password.trim().length<10||form.name.trim().length<2))
      throw Error("Enter a name, 10-digit mobile and password of at least 10 characters.");
    const account={name:form.name,mobile:form.mobile,password:form.password};
    if(admin){
      const terms={joining_fee:Number(form.joining_fee),monthly_fee:Number(form.monthly_fee),platform_share:Number(form.platform_share)};
      if(!form.joining_fee.trim()||!form.monthly_fee.trim()||!form.platform_share.trim()||
         Object.values(terms).some(x=>!Number.isFinite(x)||x<0)||terms.platform_share>100||
         !Number.isInteger(terms.joining_fee)||!Number.isInteger(terms.monthly_fee))
        throw Error("Use whole rupees and a share from 0 to 100.");
      if(editing)await api("/platform/partners/"+editing+"/terms",{method:"PUT",body:terms});
      else await api("/platform/partners",{method:"POST",body:{...account,city:form.city,state:form.state,terms}});
    } else await api("/partner/members",{method:"POST",body:{...account,role}});
    reset();
  });
  const toggle=(id:string,active:boolean)=>run(()=>api(admin?"/platform/partners/"+id+"/active":"/partner/members/"+id,{method:"PATCH",body:{active:!active}}));
  if(loading)return <ActivityIndicator/>;
  return <ScrollView style={{backgroundColor:"#f0f5f4"}} contentContainerStyle={{padding:16,paddingTop:32}}>
    <View style={{width:"100%",maxWidth:920,alignSelf:"center",gap:14}}>
      <View style={[s.card,{backgroundColor:"#103a39",padding:24}]}>
        <Text style={{color:"#91e7bc",fontWeight:"800",letterSpacing:2}}>NEDS  /  SUPER STORE</Text>
        <Text style={{color:"white",fontSize:27,fontWeight:"800"}}>{admin?"City partners":data?data.city+", "+data.state:"City Partner"}</Text>
        <Text style={{color:"#d8f0e9"}}>{user?.name||"Sign in with your registered mobile number"}</Text>
        {user&&<View style={s.row}>
          {admin&&action("Dashboard",()=>router.replace("/admin/dashboard" as any),true)}
          {(admin||partner)&&action("Refresh",()=>run(refresh,false),true)}
          {action("Sign out",()=>run(async()=>{await logout();reset();},false),true)}
        </View>}
      </View>
      {!!error&&<Text accessibilityRole="alert" style={{color:"#a32525",padding:10}}>{error}</Text>}
      {busy&&<ActivityIndicator/>}
      {!user?<View style={s.card}>{field("mobile","Mobile",true)}{field("password","Password")}
        {action(visible?"Hide password":"Show password",()=>show(!visible),true)}
        {action("Sign in",()=>run(async()=>{await login(form.mobile,form.password);reset();},false))}
      </View>:!admin&&!partner?<Text>Sign in with a City Partner or Super Admin account.</Text>:<>
        {partner&&data&&<View style={s.card}>
          <Text style={s.title}>{data.live_count} open orders</Text>
          <Text>Monthly server fee {money(data.terms.monthly_fee)} · Partner share {100-data.terms.platform_share}% after expenses</Text>
          {data.orders.map(o=><View key={o.id} style={s.item}>
            <Text style={s.title}>#{o.id.slice(-8)} · {money(o.total)}</Text><Text>{o.status.replace(/_/g," ")}</Text>
            {!!o.assignable&&action(assignment===o.id?"Cancel":"Assign rider",()=>choose(assignment===o.id?"":o.id),true)}
            {assignment===o.id&&o.assignable&&<View style={s.row}>
              {!data.members.some(m=>m.role==="rider"&&m.active)&&<Text>Approve a rider first.</Text>}
              {data.members.filter(m=>m.role==="rider"&&m.active).map(m=><View key={m.id}>
                {action(m.name,()=>run(async()=>{await api("/deliveries/"+o.assignable+"/assign",{method:"POST",body:{rider_id:m.id}});choose("");}))}
              </View>)}
            </View>}
          </View>)}
        </View>}
        <View style={s.card}>
          <Text style={s.title}>{admin?editing?"Edit terms · "+form.city:"Register city partner":"Register team member"}</Text>
          {!editing&&<>
            {admin?<View style={s.row}>{field("city","City")}{field("state","State")}</View>:
              <View style={s.row}>{action("Seller",()=>setRole("seller"),role!=="seller")}{action("Rider",()=>setRole("rider"),role!=="rider")}</View>}
            <View style={s.row}>{field("name","Full name")}{field("mobile","Mobile",true)}</View>
            {field("password","Password · 10+ characters")}
            {action(visible?"Hide password":"Show password",()=>show(!visible),true)}
          </>}
          {admin&&<View style={s.row}>{field("joining_fee","Joining fee ₹",true)}{field("monthly_fee","Monthly server fee ₹",true)}{field("platform_share","NEDS profit share %",true)}</View>}
          {action(editing?"Save terms":admin?"Create partner":"Register for approval",submit)}
          {!!editing&&action("Cancel",reset,true)}
        </View>
        <View style={s.card}><Text style={s.title}>{admin?"Registered cities":"Sellers & riders"}</Text>
          {admin?partners.map(p=><View key={p.id} style={s.item}>
            <Text style={s.title}>{p.city}, {p.state} · {p.active?"Active":"Suspended"}</Text>
            <Text>{p.name} · {money(p.terms.joining_fee)} joining · {money(p.terms.monthly_fee)}/month</Text>
            <Text>NEDS {p.terms.platform_share}% · Partner {100-p.terms.platform_share}%</Text>
            <View style={s.row}>{action("Edit terms",()=>{edit(p.id);set({...blank,city:p.city,joining_fee:String(p.terms.joining_fee),monthly_fee:String(p.terms.monthly_fee),platform_share:String(p.terms.platform_share)});},true)}
              {action(p.active?"Suspend login":"Enable login",()=>toggle(p.id,p.active),true)}</View>
          </View>):data?.members.map(m=><View key={m.id} style={s.item}>
            <Text>{m.name} · {m.role} · {m.active?"active":m.approval||"inactive"}</Text>
            {action(m.active?"Suspend":"Approve",()=>toggle(m.id,m.active),true)}
          </View>)}
        </View>
      </>}
      <Text style={s.label}>Next Era Digital Solutions · Learn • Grow • Succeed</Text>
    </View>
  </ScrollView>;
}
const s=StyleSheet.create({
  card:{padding:18,gap:12,backgroundColor:"white",borderRadius:18},
  row:{flexDirection:"row",flexWrap:"wrap",gap:10},
  title:{fontSize:18,fontWeight:"700",color:"#113634"},
  label:{fontSize:13,fontWeight:"600",color:"#42605b"},
  btn:{minHeight:44,justifyContent:"center",alignItems:"center",borderRadius:10,paddingHorizontal:16,backgroundColor:"#087259"},
  light:{backgroundColor:"#dff5eb"},
  input:{minHeight:46,backgroundColor:"#f7faf9",borderWidth:1,borderColor:"#cddfd9",borderRadius:9,paddingHorizontal:12,color:"#112e29"},
  item:{paddingVertical:14,gap:9,borderTopWidth:1,borderColor:"#dfebe7"}
});
