/* Where the site's answers go.
   One Google Form collects everything: results from The Minor Chord and The Major Chord,
   Clef Notes sign-ups, and enquiries. The Form's answers land in a Google Sheet.
   The Form, "Working Title: site responses", and its Sheet live in the working-title.org
   Google account, in the shared drive "Working Title", folder "02 Responses".
   To point the site at a different Form: publish that Form, open it to anyone with the link,
   then paste its address and its field numbers below.
   "code" is a short result code. The mailer in the working-title.org Google account reads it
   to choose which result PDF to email. It only ever names one of the site's own results. */
window.WT = {
  form: "https://docs.google.com/forms/d/e/1FAIpQLScpEBIdniqkInJKhd7soAcrJ0x7kWHuRp4eQJ0ANy6c0yjyug/formResponse",
  fields: {
    tool: "entry.1489393357",
    result: "entry.1379384833",
    answers: "entry.974863110",
    email: "entry.2109321469",
    name: "entry.1150568516",
    organization: "entry.1339636792",
    message: "entry.464331776",
    code: "entry.2070698859"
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
  isEmail: function (s) { return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(s || "").trim()); },
  /* The optional step after the last question of either chord. Draws itself into `box` and
     resolves with { email, notes }. email is "" when the visitor skips. */
  askEmail: function (box, opts) {
    var many = !!(opts && opts.plural), word = many ? "results" : "result", self = this;
    return new Promise(function (resolve) {
      box.innerHTML =
        '<div class="capture">' +
          '<div class="tag">Your ' + word + (many ? " are" : " is") + ' ready</div>' +
          '<div class="q">Where should we send a copy?</div>' +
          '<p class="cap-sub">We will email your ' + word + ' to you as a PDF. You will also see ' + (many ? "them" : "it") + ' on the next screen.</p>' +
          '<div class="gate-row"><input id="capEmail" type="email" placeholder="you@yourwork.com" autocomplete="email" aria-label="Your email address">' +
          '<button class="btn" type="button" id="capGo">Show my ' + word + '</button></div>' +
          '<label class="cap-check"><input type="checkbox" id="capNotes"><span>Also send me Clef Notes, the short reads from Jan.</span></label>' +
          '<div class="note" id="capNote" role="status" hidden></div>' +
          '<button class="cap-skip" type="button" id="capSkip">Skip this and show my ' + word + '</button>' +
        '</div>';
      var email = box.querySelector("#capEmail"), note = box.querySelector("#capNote");
      function go() {
        var v = email.value.trim();
        if (!self.isEmail(v)) { note.textContent = "That address doesn\u2019t look complete. Check it, or skip this step."; note.hidden = false; email.focus(); return; }
        resolve({ email: v, notes: box.querySelector("#capNotes").checked });
      }
      box.querySelector("#capGo").addEventListener("click", go);
      email.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      box.querySelector("#capSkip").addEventListener("click", function () { resolve({ email: "", notes: false }); });
    });
  }
};
