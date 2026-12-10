import express from 'express';
import jwt from 'jsonwebtoken';
const app = express();
app.get('/orders/:id', (req, res) => { jwt.verify(req.headers.authorization, process.env.KEY); res.send('ok'); });
app.listen(3000);
