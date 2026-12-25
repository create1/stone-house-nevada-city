// Preview funnel: deliberately makes no network requests, so it cannot book, charge or email.
(() => {
  const PRICE = 45;
  const CAPACITY = 30;
  const $ = (id) => document.getElementById(id);
  const form = $("bk-form");
  const steps = [...form.querySelectorAll("fieldset")];
  const markers = [...document.querySelectorAll(".bk-steps li")];
  let step = 0;
  let when = "";

  const count = (name) => Math.max(0, Math.floor(Number(form.elements[name].value) || 0));
  const guests = () => count("wine") + count("beer");
  const money = (n) => "$" + n.toLocaleString("en-US");

  function update() {
    const n = guests();
    $("bk-when").textContent = when || "No date chosen";
    $("bk-who").textContent = `${n} ${n === 1 ? "guest" : "guests"}`;
    $("bk-total").textContent = money(n * PRICE);
  }

  function show(next) {
    step = next;
    steps.forEach((el, i) => (el.hidden = i !== step));
    markers.forEach((el, i) => (i === step ? el.setAttribute("aria-current", "step") : el.removeAttribute("aria-current")));
    $("bk-back").hidden = step === 0;
    $("bk-next").textContent = step === 3 ? `Pay ${money(guests() * PRICE)}` : "Continue";
    $("bk-error").textContent = "";
    if (step !== 3) return;
    const rows = [
      ["When", when],
      ["Flights", `${count("wine")} wine, ${count("beer")} beer`],
      ["Name", form.elements.name.value],
      ["Email", form.elements.email.value],
      ["Total", money(guests() * PRICE)],
    ];
    $("bk-review").replaceChildren(
      ...rows.flatMap(([term, value]) => {
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = term;
        dd.textContent = value;
        return [dt, dd];
      }),
    );
  }

  function problem() {
    if (step === 0 && !when) return "Choose a date to continue.";
    if (step === 1 && (guests() < 1 || guests() > CAPACITY)) return `Choose between 1 and ${CAPACITY} guests.`;
    if (step === 2) {
      const bad = [...steps[2].querySelectorAll("input")].find((el) => !el.checkValidity() || (el.required && !el.value.trim()));
      if (bad) return bad.name === "age" ? "Please confirm your group is 21 or older." : "Please fill in your name, email and phone.";
    }
    return "";
  }

  const day = new Date();
  const format = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
  while ($("bk-dates").children.length < 8) {
    day.setDate(day.getDate() + 1);
    const time = day.getDay() === 5 ? "4 PM" : day.getDay() === 0 ? "2 PM" : "";
    if (!time) continue;
    const label = `${format.format(day)}, ${time}`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      when = label;
      for (const other of $("bk-dates").children) other.setAttribute("aria-pressed", String(other === button));
      $("bk-error").textContent = "";
      update();
    });
    $("bk-dates").append(button);
  }

  form.addEventListener("input", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const error = problem();
    if (error) return void ($("bk-error").textContent = error);
    if (step < 3) return show(step + 1);
    form.hidden = true;
    $("bk-done").hidden = false;
    $("bk-done").focus();
  });
  $("bk-back").addEventListener("click", () => show(step - 1));
  $("bk-again").addEventListener("click", () => {
    form.reset();
    when = "";
    for (const button of $("bk-dates").children) button.setAttribute("aria-pressed", "false");
    $("bk-done").hidden = true;
    form.hidden = false;
    show(0);
    update();
  });
  update();
})();
