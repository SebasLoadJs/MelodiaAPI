(function(root,factory){
 const api=factory()
 if(typeof module==='object'&&module.exports)module.exports=api
 else root.MelodiaPlayground=api
})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict'
 const secret=name=>/^(api[-_]?key|x-api-key|media_token|authorization)$/i.test(name)
 function request(operation,values={},bodyText='',file=null,origin){
  if(!operation||!/^\/v1\/[a-zA-Z0-9/_-]+$/.test(operation.path)||!['GET','POST'].includes(operation.method))throw new Error('Operación no compatible')
  const url=new URL(operation.path,origin)
  if(url.origin!==new URL(origin).origin)throw new Error('Origen no permitido')
  for(const p of operation.parameters||[]){
   if(p.in!=='query'||secret(p.name))continue
   const value=String(values[p.name]??'').trim()
   if(!value&&p.required)throw new Error('Completa el parámetro '+p.name)
   if(value){
    const schema=p.schema||{}
    if(schema.enum&&!schema.enum.some(v=>String(v)===value))throw new Error('Valor no permitido: '+p.name)
    if(schema.type==='integer'||schema.type==='number'){
     const n=Number(value)
     if(!Number.isFinite(n)||(schema.type==='integer'&&!Number.isInteger(n))||(schema.minimum!==undefined&&n<schema.minimum)||(schema.maximum!==undefined&&n>schema.maximum))throw new Error('Valor fuera de rango: '+p.name)
    }
    if(schema.maxLength!==undefined&&value.length>schema.maxLength)throw new Error('Valor demasiado largo: '+p.name)
    url.searchParams.set(p.name,value)
   }
  }
  const headers={Accept:'application/json, application/octet-stream, image/*, audio/*, application/pdf'}
  let body
  const content=operation.requestBody?.content
  if(operation.method==='POST'){
   if(content?.['multipart/form-data']){
    if(!file)throw new Error('Selecciona un archivo')
    if(file.size>8*1024*1024)throw new Error('El archivo supera 8 MiB')
    body=new FormData();body.append('file',file)
   }else if(content?.['application/json']){
    let parsed
    try{parsed=JSON.parse(bodyText)}catch{throw new Error('JSON inválido')}
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('El cuerpo debe ser un objeto JSON')
    for(const key of content['application/json'].schema?.required||[])if(!Object.hasOwn(parsed,key)||parsed[key]===null||parsed[key]==='')throw new Error('Completa el campo '+key)
    body=JSON.stringify(parsed);headers['Content-Type']='application/json'
   }else throw new Error('Formato de entrada no documentado')
  }
  return {url:url.href,method:operation.method,headers,body}
 }
 const shell=value=>"'"+String(value).replace(/'/g,"'\\''")+"'"
 function curl(req){
  const args=['curl','-X',req.method,shell(req.url),'-H','"Authorization: Bearer $MELODIA_API_KEY"']
  if(typeof req.body==='string')args.push('-H',shell('Content-Type: application/json'),'--data-binary',shell(req.body))
  else if(req.body)args.push('-F',shell('file=@/path/to/file'))
  return args.join(' ')
 }
 function sample(schema={}){
  if(schema.example!==undefined)return schema.example
  if(schema.default!==undefined)return schema.default
  if(schema.enum?.length)return schema.enum[0]
  if(schema.type==='object'||schema.properties)return Object.fromEntries((schema.required||[]).map(k=>[k,sample(schema.properties?.[k]||{})]))
  if(schema.type==='array')return Array.from({length:Math.min(schema.minItems||0,5)},()=>sample(schema.items||{}))
  if(schema.type==='integer'||schema.type==='number')return schema.minimum??1
  if(schema.type==='boolean')return false
  return ''
 }
 function node(req){
  const lines=['import { writeFile'+(req.body&&typeof req.body!=='string'?', readFile':'')+' } from "node:fs/promises";','const url = '+JSON.stringify(req.url)+';','const headers = { Authorization: "Bearer " + process.env.MELODIA_API_KEY };']
  if(typeof req.body==='string')lines.push('headers["Content-Type"] = "application/json";','const body = '+JSON.stringify(req.body)+';')
  else if(req.body)lines.push('const body = new FormData();','body.append("file", new Blob([await readFile("./input.bin")]), "input.bin");')
  else lines.push('const body = undefined;')
  lines.push('const res = await fetch(url, { method: '+JSON.stringify(req.method)+', headers, body, redirect: "error" });','if (!res.ok) throw new Error(await res.text());','if (res.headers.get("content-type")?.includes("json")) {','  console.log(await res.json());','} else {','  await writeFile("result.bin", Buffer.from(await res.arrayBuffer()));','}')
  return lines.join('\n')
 }
 function python(req){
  const lines=['import os','import requests','','url = '+JSON.stringify(req.url),'headers = {"Authorization": "Bearer " + os.environ["MELODIA_API_KEY"]}']
  const call='requests.request('+JSON.stringify(req.method)+', url, headers=headers, timeout=60, allow_redirects=False'
  if(typeof req.body==='string')lines.push('headers["Content-Type"] = "application/json"','response = '+call+', data='+JSON.stringify(req.body)+'.encode("utf-8"))')
  else if(req.body)lines.push('with open("input.bin", "rb") as file:','    response = '+call+', files={"file": file})')
  else lines.push('response = '+call+')')
  lines.push('if not 200 <= response.status_code < 300:','    raise RuntimeError(response.text)','if "json" in response.headers.get("Content-Type", ""):','    print(response.json())','else:','    with open("result.bin", "wb") as file:','        file.write(response.content)')
  return lines.join('\n')
 }
 return {request,curl,node,python,sample}
})
