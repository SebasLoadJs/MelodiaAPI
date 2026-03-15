const axios = require('axios');
const { fromBuffer } = require('file-type');
const qs = require('qs');

const tool = [ 'removebg', 'enhance', 'upscale', 'restore', 'colorize' ];

const pxpic = {
 upload: async (filePath) => {
  const buffer = Buffer.isBuffer(filePath) ? filePath : Buffer.from(filePath)
  const { ext, mime } = (await fromBuffer(buffer)) || {};
  if (!ext || !mime) throw new Error('Tipo de archivo no soportado.')
  const fileName = Date.now() + "." + ext;

  const folder = "uploads";
  const responsej = await axios.post("https://pxpic.com/getSignedUrl", { folder, fileName }, {
    headers: {
      "Content-Type": "application/json",
    },
    timeout: 20000
  });

  const { presignedUrl } = responsej.data;

  await axios.put(presignedUrl, buffer, {
    headers: {
      "Content-Type": mime,
    },
    timeout: 20000,
    maxBodyLength: 25 * 1024 * 1024,
    maxContentLength: 25 * 1024 * 1024
  });

  const cdnDomain = "https://files.fotoenhancer.com/uploads/";
  const sourceFileUrl = cdnDomain + fileName;

  return sourceFileUrl;
  },
   create: async (filePath, tools) => {
    if (!tool.includes(tools)) { 
        return `Pilih salah satu dari tools ini: ${tool.join(', ')}`; 
    }
     const url = await pxpic.upload(filePath);
    let data = qs.stringify({
      'imageUrl': url,
      'targetFormat': 'png',
      'needCompress': 'no',
      'imageQuality': '100',
      'compressLevel': '6',
      'fileOriginalExtension': 'png',
      'aiFunction': tools,
      'upscalingLevel': ''
    });

      let config = {
        method: 'POST',
        url: 'https://pxpic.com/callAiFunction',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Android 10; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/png,image/svg+xml,*/*;q=0.8',
        'Content-Type': 'application/x-www-form-urlencoded',
        'accept-language': 'id-ID'
      },
        data: data,
        timeout: 45000
      };

    const api = await axios.request(config);
    return api.data;
  }
}

module.exports = function(app) {
app.get('/imagecreator/removebg', async (req, res) => {
       const { url } = req.query
          try {
             if (!url) return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });

             const data = await getBuffer(url)
             const image = Buffer.isBuffer(data) ? data : Buffer.from(data)
             const ft = await fromBuffer(image).catch(() => null)
             if (!ft || !ft.mime || !ft.mime.startsWith('image/')) {
               return res.status(415).json({ status: false, code: 415, error: 'URL no es una imagen valida.' });
             }
             const result = await pxpic.create(image, "removebg")
             const out = result && result.resultImageUrl ? result.resultImageUrl : null
             if (!out) return res.status(502).json({ status: false, code: 502, error: 'Proveedor no devolvio resultImageUrl.' })

             return res.status(200).json({
               status: true,
               result: out
             })
          } catch (error) {
             return res.status(502).json({ status: false, code: 502, error: error.message });
          }
});

app.get('/imagecreator/remini', async (req, res) => {
       const { url } = req.query
          try {
             if (!url) return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });

             const data = await getBuffer(url)
             const image = Buffer.isBuffer(data) ? data : Buffer.from(data)
             const ft = await fromBuffer(image).catch(() => null)
             if (!ft || !ft.mime || !ft.mime.startsWith('image/')) {
               return res.status(415).json({ status: false, code: 415, error: 'URL no es una imagen valida.' });
             }
             const result = await pxpic.create(image, "enhance")
             const out = result && result.resultImageUrl ? result.resultImageUrl : null
             if (!out) return res.status(502).json({ status: false, code: 502, error: 'Proveedor no devolvio resultImageUrl.' })

             return res.status(200).json({
               status: true,
               result: out
             })
          } catch (error) {
             return res.status(502).json({ status: false, code: 502, error: error.message });
          }
});

app.get('/imagecreator/upscale', async (req, res) => {
       const { url } = req.query
          try {
             if (!url) return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });

             const data = await getBuffer(url)
             const image = Buffer.isBuffer(data) ? data : Buffer.from(data)
             const ft = await fromBuffer(image).catch(() => null)
             if (!ft || !ft.mime || !ft.mime.startsWith('image/')) {
               return res.status(415).json({ status: false, code: 415, error: 'URL no es una imagen valida.' });
             }
             const result = await pxpic.create(image, "upscale")
             const out = result && result.resultImageUrl ? result.resultImageUrl : null
             if (!out) return res.status(502).json({ status: false, code: 502, error: 'Proveedor no devolvio resultImageUrl.' })

             return res.status(200).json({
               status: true,
               result: out
             })
          } catch (error) {
             return res.status(502).json({ status: false, code: 502, error: error.message });
          }
});

app.get('/imagecreator/colorize', async (req, res) => {
       const { url } = req.query
          try {
             if (!url) return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });

             const data = await getBuffer(url)
             const image = Buffer.isBuffer(data) ? data : Buffer.from(data)
             const ft = await fromBuffer(image).catch(() => null)
             if (!ft || !ft.mime || !ft.mime.startsWith('image/')) {
               return res.status(415).json({ status: false, code: 415, error: 'URL no es una imagen valida.' });
             }
             const result = await pxpic.create(image, "colorize")
             const out = result && result.resultImageUrl ? result.resultImageUrl : null
             if (!out) return res.status(502).json({ status: false, code: 502, error: 'Proveedor no devolvio resultImageUrl.' })

             return res.status(200).json({
               status: true,
               result: out
             })
          } catch (error) {
             return res.status(502).json({ status: false, code: 502, error: error.message });
          }
});
}
