require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool } = require('./index');

const init = async () => {
    const sql = fs.readFileSync(
        path.join(__dirname, 'schema.sql'),
        'utf8'
    );

    await pool.query(sql);
    await require('../engine/blocks').seedBuiltins();

    console.log('Database schema ready');
};

module.exports = { init };