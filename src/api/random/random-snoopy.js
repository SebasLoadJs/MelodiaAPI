const fs = require('fs');
const path = require('path');

module.exports = function (app) {
    app.get('/random/snoopy', (req, res) => {
        try {
            const settingsPath = path.join(__dirname, '../../settings.json');
            const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
            const images = settings.snoopyImages || [];

            if (!images.length) {
                return res.status(404).json({
                    status: false,
                    error: 'No hay imagenes de Snoopy configuradas en snoopyImages.'
                });
            }

            const randomImage = images[Math.floor(Math.random() * images.length)];
            return res.status(200).json({
                status: true,
                result: {
                    image: randomImage,
                    total: images.length
                }
            });
        } catch (error) {
            return res.status(500).json({
                status: false,
                error: error.message
            });
        }
    });
};
