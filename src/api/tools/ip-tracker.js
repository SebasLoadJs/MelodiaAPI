const axios = require('axios');

module.exports = function(app) {
    app.get('/tools/ip-tracker', async (req, res) => {
        try {
            const ip = req.query.ip;

            if (!ip) {
                return res.status(400).json({
                    status: false,
                    code: 400,
                    creator: 'Melodia',
                    error: 'Falta parametro query ?ip= (ejemplo: ?ip=8.8.8.8)'
                });
            }

            // Using ip-api to gather rich geolocation details
            const apiUrl = `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,query`;
            const reqData = await axios.get(apiUrl, { timeout: 12000 });

            if (reqData.data.status !== 'success') {
                return res.status(404).json({
                    status: false,
                    code: 404,
                    creator: 'Melodia',
                    error: 'IP Invalida o no encontrada'
                });
            }

            const geo = reqData.data;

            res.setHeader('Content-Type', 'application/json');
            return res.status(200).json({
                status: true,
                code: 200,
                creator: 'Melodia',
                data: {
                    ip: geo.query,
                    is_valid: true,
                    country: geo.country,
                    country_code: geo.countryCode,
                    region: geo.regionName,
                    city: geo.city,
                    zipcode: geo.zip,
                    coordinates: {
                        latitude: geo.lat,
                        longitude: geo.lon
                    },
                    timezone: geo.timezone,
                    isp: geo.isp,
                    organization: geo.org,
                    asn: geo.as
                }
            });
            
        } catch (error) {
            console.error('IP Tracker API Error:', error);
            return res.status(500).json({
                status: false,
                code: 500,
                creator: 'Melodia',
                error: 'Internal Server Error'
            });
        }
    });
};
