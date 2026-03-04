const axios = require('axios')
const fetch = require('node-fetch')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')

async function resolveRedirectOnce(url) {
    try {
        const res = await axios.get(url, {
            maxRedirects: 0,
            timeout: 12000,
            validateStatus: (s) => s >= 200 && s < 400
        })
        const loc = res && res.headers ? (res.headers.location || res.headers.Location) : null
        return loc || url
    } catch {
        return url
    }
}

async function ytmp3(url) {
    const headers = {
        "accept": "*/*",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua": "\"Not A(Brand\";v=\"8\", \"Chromium\";v=\"132\"",
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": "\"Android\"",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "cross-site",
        "Referer": "https://id.ytmp3.mobi/",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    };

    try {
        const initial = await fetch(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers });
        const init = await initial.json();

        const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1];
        if (!id) throw new Error("Gagal mengambil ID video.");

        let format = 'mp3';
        let convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`;

        const converts = await fetch(convertURL, { headers });
        const convert = await converts.json();

        let info = {};
        for (let i = 0; i < 3; i++) {
            const j = await fetch(convert.progressURL, { headers });
            info = await j.json();
            console.log(`Progress (${i + 1}):`, info);
            if (info.progress === 3) break;
        }

        return {
            url: await resolveRedirectOnce(convert.downloadURL),
            title: info.title
        };
    } catch (error) {
        console.error('Terjadi kesalahan:', error);
        return null;
    }
}


async function ytmp4(url) {
    const headers = {
        "accept": "*/*",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua": "\"Not A(Brand\";v=\"8\", \"Chromium\";v=\"132\"",
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": "\"Android\"",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "cross-site",
        "Referer": "https://id.ytmp3.mobi/",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    };

    try {
        const initial = await fetch(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers });
        const init = await initial.json();

        const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1];
        if (!id) throw new Error("Gagal mengambil ID video.");

        let format = 'mp4';
        let convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`;

        const converts = await fetch(convertURL, { headers });
        const convert = await converts.json();

        let info = {};
        for (let i = 0; i < 3; i++) {
            const j = await fetch(convert.progressURL, { headers });
            info = await j.json();
            console.log(`Progress (${i + 1}):`, info);
            if (info.progress === 3) break;
        }

        return {
            url: await resolveRedirectOnce(convert.downloadURL),
            title: info.title
        };
    } catch (error) {
        console.error('Terjadi kesalahan:', error);
        return null;
    }
}

module.exports = function (app) {
app.get('/download/ytmp3', async (req, res) => {
       const { url } = req.query
        try {
            try {
                const directUrl = await getDirectAudioUrl(url)
                return res.status(200).json({
                    status: true,
                    result: directUrl,
                    source: 'yt-dlp'
                })
            } catch (_) {
                const results = await ytmp3(url);
                return res.status(200).json({
                    status: true,
                    result: results && results.url ? results.url : null
                });
            }
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});

app.get('/download/ytmp4', async (req, res) => {
       const { url } = req.query
        try {
            try {
                const directUrl = await getDirectVideoUrl(url)
                return res.status(200).json({
                    status: true,
                    result: directUrl,
                    source: 'yt-dlp'
                })
            } catch (_) {
                const results = await ytmp4(url);
                return res.status(200).json({
                    status: true,
                    result: results && results.url ? results.url : null
                });
            }
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
