'use strict'
const definitions={
 INVALID_PARAMETER:[400,'Revisa los parámetros requeridos y sus valores.',false],
 API_KEY_REQUIRED:[401,'Envía Authorization: Bearer con tu clave API.',false],
 INVALID_API_KEY:[401,'Verifica que tu clave esté activa o genera una nueva.',false],
 INVALID_MEDIA_TOKEN:[401,'Solicita un enlace firmado nuevo.',false],
 UNAUTHORIZED:[401,'Autentica la solicitud con una clave válida.',false],
 INSUFFICIENT_SCOPE:[403,'Usa una clave con el permiso de esta operación.',false],
 RESOURCE_NOT_FOUND:[404,'Verifica la ruta y el identificador solicitado.',false],
 METHOD_NOT_ALLOWED:[405,'Consulta el método HTTP documentado.',false],
 PAYLOAD_TOO_LARGE:[413,'Reduce el tamaño del archivo o del cuerpo.',false],
 URI_TOO_LONG:[414,'Reduce la longitud de los parámetros de consulta.',false],
 UNSUPPORTED_MEDIA_TYPE:[415,'Usa el formato de entrada documentado.',false],
 UNPROCESSABLE_INPUT:[422,'Comprueba el contenido del archivo o los parámetros.',false],
 CREDIT_LIMIT_REACHED:[429,'Consulta tu consumo y el límite de tu plan.',false],
 RATE_LIMIT_EXCEEDED:[429,'Reduce la frecuencia y respeta Retry-After cuando exista.',true],
 INTERNAL_ERROR:[500,'Contacta con soporte si persiste; incluye el requestId.',false],
 PROVIDER_UNAVAILABLE:[502,'El proveedor no pudo completar la solicitud.',true],
 ENDPOINT_UNAVAILABLE:[503,'Consulta la disponibilidad de la operación en el catálogo.',false],
 SERVICE_UNAVAILABLE:[503,'Consulta el estado del servicio antes de reintentar.',true],
 PROCESSING_TIMEOUT:[504,'Reduce la carga de entrada o vuelve a intentarlo más tarde.',true]
}
const defaults={400:'INVALID_PARAMETER',401:'UNAUTHORIZED',403:'INSUFFICIENT_SCOPE',404:'RESOURCE_NOT_FOUND',405:'METHOD_NOT_ALLOWED',413:'PAYLOAD_TOO_LARGE',414:'URI_TOO_LONG',415:'UNSUPPORTED_MEDIA_TYPE',422:'UNPROCESSABLE_INPUT',429:'RATE_LIMIT_EXCEEDED',500:'INTERNAL_ERROR',502:'PROVIDER_UNAVAILABLE',503:'SERVICE_UNAVAILABLE',504:'PROCESSING_TIMEOUT'}
function normalizeError(status,data={},retryAfter){
 const raw=typeof data?.error==='string'?data.error:data?.error?.message
 const explicit=data?.errorCode
 const code=Object.hasOwn(definitions,explicit)&&definitions[explicit][0]===status?explicit:defaults[status]||'INTERNAL_ERROR'
 const def=definitions[code]
 const message=status>=500?'Servicio no disponible temporalmente':typeof raw==='string'?raw.slice(0,500):'No se pudo completar la solicitud.'
 const param=typeof data?.param==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(data.param)?data.param:null
 const seconds=typeof retryAfter==='string'&&/^\d{1,8}$/.test(retryAfter)?Number(retryAfter):null
 // Keep the existing v1 code stable; reason is a new, more specific machine code.
 return {code:status>=500?'SERVICE_UNAVAILABLE':'HTTP_'+status,reason:code,message,hint:def[1],retryable:def[2],...(param?{param}:{}),...(seconds!==null&&def[2]?{retryAfterSeconds:seconds}:{})}
}
module.exports={definitions,normalizeError}
