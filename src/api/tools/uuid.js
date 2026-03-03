const crypto = require('crypto');

module.exports = function (app) {
    app.get('/tools/uuid', (req, res) => {
        try {
            const id = crypto.randomUUID();
            res.status(200).json({
                status: true,
                result: id
            });
        } catch (error) {
            res.status(500).json({
                status: false,
                error: error.message
            });
        }
    });
};
