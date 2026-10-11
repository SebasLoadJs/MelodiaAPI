const axios = require("axios")

function positiveNumber(value, fallback, min, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

const TTS_MODEL_CONCURRENCY = positiveNumber(process.env.TTS_MODEL_CONCURRENCY, 3, 1, 12)
const TTS_UPSTREAM_TIMEOUT_MS = positiveNumber(process.env.TTS_UPSTREAM_TIMEOUT_MS, 15_000, 3000, 120_000)
const TTS_MAX_CHARS = positiveNumber(process.env.TTS_MAX_CHARS, 500, 20, 10_000)

async function mapWithConcurrency(items, concurrency, mapper) {
  const list = Array.from(items || [])
  const results = new Array(list.length)
  let cursor = 0

  const workers = Array.from({ length: Math.min(concurrency, list.length) }, async () => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= list.length) return
      results[index] = await mapper(list[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

async function generate(text) {

  var xstr = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

  var xput = ['𝗮', '𝗯', '𝗰', '𝗱', '𝗲', '𝗳', '𝗴', '𝗵', '𝗶', '𝗷', '𝗸', '𝗹', '𝗺', '𝗻', '𝗼', '𝗽', '𝗾', '𝗿', '𝘀', '𝘁', '𝘂', '𝘃', '𝘄', '𝘅', '𝘆', '𝘇', '𝟭', '𝟮', '𝟯', '𝟰', '𝟱', '𝟲', '𝟳', '𝟴', '𝟵', '𝟬']

  var replacer = []
  xstr.map((a, b) => replacer.push({
    aseli: a,
    result: xput[b]
  }))
  var str = text.toLowerCase().split('')
  var output = []
  str.map(v => {
    const find = replacer.find(x => x.aseli == v)
    find ? output.push(find.result): output.push(v)
  })
  return output.join('')
}

const models = {
  miku: {
    voice_id: "67aee909-5d4b-11ee-a861-00163e2ac61b", voice_name: "Hatsune Miku"
  },
  nahida: {
    voice_id: "67ae0979-5d4b-11ee-a861-00163e2ac61b", voice_name: "Nahida (Exclusive)"
  },
  nami: {
    voice_id: "67ad95a0-5d4b-11ee-a861-00163e2ac61b", voice_name: "Nami"
  },
  ana: {
    voice_id: "f2ec72cc-110c-11ef-811c-00163e0255ec", voice_name: "Ana(Female)"
  },
  optimus_prime: {
    voice_id: "67ae0f40-5d4b-11ee-a861-00163e2ac61b", voice_name: "Optimus Prime"
  },
  goku: {
    voice_id: "67aed50c-5d4b-11ee-a861-00163e2ac61b", voice_name: "Goku"
  },
  taylor_swift: {
    voice_id: "67ae4751-5d4b-11ee-a861-00163e2ac61b", voice_name: "Taylor Swift"
  },
  elon_musk: {
    voice_id: "67ada61f-5d4b-11ee-a861-00163e2ac61b", voice_name: "Elon Musk"
  },
  mickey_mouse: {
    voice_id: "67ae7d37-5d4b-11ee-a861-00163e2ac61b", voice_name: "Mickey Mouse"
  },
  kendrick_lamar: {
    voice_id: "67add638-5d4b-11ee-a861-00163e2ac61b", voice_name: "Kendrick Lamar"
  },
  angela_adkinsh: {
    voice_id: "d23f2adb-5d1b-11ee-a861-00163e2ac61b", voice_name: "Angela Adkinsh"
  },
  eminem: {
    voice_id: "c82964b9-d093-11ee-bfb7-e86f38d7ec1a", voice_name: "Eminem"
  }
};

async function tts(text, options = {}) {
  const signal = options.signal || undefined
  function getInspepek() {
    return `${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
  }

  const InsAgents = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/58.0.3029.110 Safari/537.3",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_12_6) AppleWebKit/602.3.12 (KHTML, like Gecko) Version/10.1.2 Safari/602.3.12",
    "Mozilla/5.0 (Linux; Android 8.0.0; Pixel 2 XL Build/OPD3.170816.012) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/67.0.3396.87 Mobile Safari/537.36"
  ];
  const randomInsAgent = InsAgents[Math.floor(Math.random() * InsAgents.length)];

  const ceker_babat_punya_ins = await mapWithConcurrency(Object.entries(models), TTS_MODEL_CONCURRENCY, async ([modelName, {
    voice_id, voice_name
  }]) => {
    if (signal && signal.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('Operation aborted')
    }
    const ngeloot = {
      raw_text: text,
      url: "https://filme.imyfone.com/text-to-speech/anime-text-to-speech/",
      product_id: "200054",
      convert_data: [{
        voice_id,
        speed: "1",
        // maksimal 100 wak normal 1
        volume: "50",
        // maksimal 100 normal 50
        text,
        pos: 0
      }]
    };

    const rekuesanu = {
      headers: {
        'Content-Type': 'application/json',
        'Accept': '*/*',
        'X-Forwarded-For': getInspepek(),
        'User-Agent': randomInsAgent
      },
    };

    try {
      const useanu = await axios.post(
        'https://voxbox-tts-api.imyfone.com/pc/v1/voice/tts',
        JSON.stringify(ngeloot),
        {
          ...rekuesanu,
          timeout: TTS_UPSTREAM_TIMEOUT_MS,
          maxContentLength: 1024 * 1024,
          maxBodyLength: 1024 * 1024,
          signal
        }
      );
      const tobrut_milik_ins = useanu.data;
      const {
        channel_id,
        oss_url
      } = tobrut_milik_ins.data.convert_result[0];
      return {
        modelName,
        channel_id,
        oss_url,
        voice_id,
        voice_name
      };
    } catch (error) {
      if (signal && signal.aborted) throw error
      if (String(process.env.REQUEST_LOGS || '') === '1') {
        console.error(`Error al procesar modelo ${modelName}:`, error && error.message ? error.message : error);
      }
      return {
        modelName,
        error: `Error al procesar modelo ${modelName}`
      };
    }
  });

  const data = ceker_babat_punya_ins.map(({
    modelName, channel_id, oss_url, voice_id, voice_name, error
  }) => {
    if (error) {
      return {
        modelName,
        error
      };
    }
    return {
      channel_id,
      voice_name,
      oss_url,
      [modelName]: oss_url,
      voice_id
    };
  });

  return data
}

module.exports = function(app) {
app.get('/tools/text-to-speech', async (req, res) => {
       const text = String(req.query.text || '').trim()
         try {
             if (!text) return res.status(400).json({ status: false, code: 400, error: 'Parametro "text" es requerido.' })
             if (text.length > TTS_MAX_CHARS) {
               return res.status(413).json({
                 status: false,
                 code: 413,
                 error: `El texto supera el maximo de ${TTS_MAX_CHARS} caracteres.`
               })
             }
             let anu = await tts(text, { signal: req.abortSignal })
             if (!Array.isArray(anu) || !anu.some(voice => voice.oss_url && !voice.error)) {
               return res.status(502).json({ status: false, code: 502, error: 'No hay proveedores TTS disponibles' })
             }
             res.status(200).json({
                 status: true,
                 result: anu
             });
         } catch (error) {
             if (req.abortSignal && req.abortSignal.aborted) return
             const msg = error && error.message ? error.message : 'Upstream error'
             return res.status(502).json({ status: false, code: 502, error: msg })
         }
 });
}
