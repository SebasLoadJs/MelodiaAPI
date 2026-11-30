'use strict'
const products={
 'stickers':['Stickers y Brat','Stickers WebP estáticos y animados, y texto gráfico para comandos de bots.','fa-face-smile'],
 'music-catalog':['Música','Canciones, artistas, álbumes e identificadores musicales.','fa-music'],
 'anime-catalog':['Anime y manga','Búsqueda de títulos y metadatos de anime y manga.','fa-tv'],
 'radio-directory':['Radio','Directorio de estaciones por país y nombre.','fa-radio'],
 'open-knowledge':['Conocimiento y ciencia','Entidades estructuradas, publicaciones científicas y DOI.','fa-book-open'],
 'geography':['Geografía','Países, ciudades y zonas horarias.','fa-earth-americas'],
 'entertainment-catalog':['Entretenimiento','Películas, series, libros y videojuegos.','fa-film'],
 'document-processing':['Documentos','Información de PDF, extracción de texto y OCR.','fa-file-lines'],
 'media-processing':['Procesamiento multimedia','Conversión de imágenes, audio y video.','fa-photo-film'],
 'speech':['Voz','Síntesis de voz y voces disponibles.','fa-volume-high'],
 'web-extraction':['Web y feeds','Extracción estructurada de HTML y RSS/Atom.','fa-globe'],
 'image-generation':['Generación de imágenes','Tarjetas de texto, fondos y paletas.','fa-image'],
 'tools':['Herramientas de desarrollo','Identificadores, codificación, texto y validación.','fa-code'],
 'api':['Plataforma','Descubrimiento de operaciones y estado del servicio.','fa-layer-group'],
 'ai-inteligencia-artificial':['Inteligencia artificial','Operaciones de IA configuradas.','fa-brain'],
 'downloader':['Multimedia autorizada','Resolución de contenido autorizado.','fa-download'],
 'search':['Búsquedas','Operaciones de descubrimiento y búsqueda.','fa-magnifying-glass'],
 'random':['Contenido aleatorio','Utilidades de entretenimiento.','fa-shuffle']
}
function publicProducts(categories){
 const grouped=new Map()
 for(const category of categories)for(const item of category.items){
  const id=item.productId
  if(!grouped.has(id)){
   const [name,description,icon]=products[id]||[category.name,'Operaciones de '+category.name+'.','fa-layer-group']
   grouped.set(id,{id,name,description,icon,operations:[],credits:{min:Infinity,max:0}})
  }
  const p=grouped.get(id)
  p.operations.push(item.operationId)
  p.credits.min=Math.min(p.credits.min,item.credits)
  p.credits.max=Math.max(p.credits.max,item.credits)
 }
 return [...grouped.values()].map(p=>({...p,endpoints:p.operations.length})).sort((a,b)=>a.name.localeCompare(b.name,'es'))
}
module.exports={publicProducts}
