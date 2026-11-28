// AI SLOP EXAMPLE: do not use or deploy. Kept only to compare against src/.
// Every problem here is fixed in the real code; see NOTES.md for the list.
const http = require('http');
const sqlite = require('node:sqlite');
const db = new sqlite.DatabaseSync('market.db');

http.createServer(function (req, res) {
  if (req.url.startsWith('/pay')) {
    var body = '';
    req.on('data', function (c) { body += c; });
    req.on('end', function () {
      var data = JSON.parse(body); // crashes the whole server on bad JSON
      // SQL built from user input: SQL injection
      var bill = db.prepare("SELECT * FROM bills WHERE id = " + data.billId).get();
      setTimeout(function () {
        db.exec("INSERT INTO payments (bill_id, amount) VALUES (" + data.billId + ", " + data.amount + ")");
        setTimeout(function () {
          // no check for negative amounts, overpayment, or who is logged in
          console.log('paid!!! ' + JSON.stringify(data));
          res.end('{"success": true, "message": "Payment processed successfully! 🎉"}');
        }, 0);
      }, 0);
    });
  } else if (req.url == '/login') {
    var u = db.prepare("SELECT * FROM users WHERE email='" + req.headers.email + "' AND password='" + req.headers.password + "'").get();
    res.end(JSON.stringify(u)); // sends the plain-text password back to the browser
  } else {
    res.end('ok');
  }
}).listen(3000);
