/* Where the site's answers go.
   One Google Form collects everything: results from The Minor Chord and The Major Chord,
   Clef Notes sign-ups, and enquiries. The Form's answers land in a Google Sheet.
   The Form, "Working Title: site responses", and its Sheet live in the working-title.org
   Google account, in the shared drive "Working Title", folder "02 Responses".
   To point the site at a different Form: publish that Form, open it to anyone with the link,
   then paste its address and its seven field numbers below. */
window.WT = {
  form: "https://docs.google.com/forms/d/e/1FAIpQLScpEBIdniqkInJKhd7soAcrJ0x7kWHuRp4eQJ0ANy6c0yjyug/formResponse",
  fields: {
    tool: "entry.1489393357",
    result: "entry.1379384833",
    answers: "entry.974863110",
    email: "entry.2109321469",
    name: "entry.1150568516",
    organization: "entry.1339636792",
    message: "entry.464331776"
  },
  /* Sends one row. Resolves true when the row left the browser, false when it could not be sent. */
  send: function (data) {
    if (!this.form) return Promise.resolve(false);
    var body = new URLSearchParams();
    for (var k in this.fields) {
      if (this.fields[k] && data[k] != null && data[k] !== "") body.append(this.fields[k], String(data[k]));
    }
    try {
      return fetch(this.form, { method: "POST", mode: "no-cors", body: body })
        .then(function () { return true; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  },
  isEmail: function (s) { return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(s || "").trim()); }
};
