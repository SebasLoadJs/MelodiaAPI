const facts = [
  'Los pulpos tienen tres corazones.',
  'La miel nunca se echa a perder si se almacena bien.',
  'Saturno flotaria en agua por su baja densidad.',
  'Las huellas de la lengua son unicas como las dactilares.',
  'Un dia en Venus dura mas que un ano en Venus.',
  'Los tiburones existen desde antes que los arboles.'
];

module.exports = function (app) {
  app.get('/random/fact', async (req, res) => {
    const idx = Math.floor(Math.random() * facts.length);
    return res.status(200).json({
      status: true,
      result: {
        fact: facts[idx],
        total: facts.length
      }
    });
  });
};
