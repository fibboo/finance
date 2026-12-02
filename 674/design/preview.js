const variant = document.querySelector('#variant');
const theme = document.querySelector('#theme');
const query = new URLSearchParams(location.search);
variant.value = query.get('variant') || '1';
theme.value = query.get('theme') || 'dark';
function configure() { document.body.dataset.variant = variant.value; document.documentElement.dataset.theme = theme.value; }
configure();
variant.addEventListener('change', configure);
theme.addEventListener('change', configure);
const inputs = [document.querySelector('#balance1'), document.querySelector('#balance2')];
function update(event) {
  const value = event.target.value;
  inputs.forEach(input => { input.value = value; });
  const amount = Number(value.replace(',', '.'));
  const difference = amount + 497;
  const valid = value.trim() !== '' && Number.isFinite(amount);
  const text = valid ? `Adjustment ${difference > 0 ? '+' : ''}${difference.toFixed(2)} USD` : 'No adjustment';
  document.querySelector('#difference1').textContent = text;
  document.querySelector('#difference2').textContent = text;
  document.querySelector('#dirty').hidden = false;
  document.querySelector('#confirm').disabled = true;
  document.querySelector('#status').textContent = 'Run Preview again to check the new balance.';
  document.querySelector('#count').textContent = valid && difference !== 0 ? '1' : '0';
}
inputs.forEach(input => input.addEventListener('input', update));
document.querySelector('#expand').addEventListener('click', event => {
 const editor = document.querySelector('#editor'); editor.hidden = !editor.hidden; event.target.setAttribute('aria-expanded', String(!editor.hidden));
});
document.querySelector('#repreview').addEventListener('click', () => {
 document.querySelector('#dirty').hidden = true;
 document.querySelector('#confirm').disabled = false;
 document.querySelector('#status').textContent = 'Check the adjustment and the resulting balance. Nothing is written until you confirm.';
 document.querySelector('#toast').textContent = 'Design preview updated · no ledger writes';
});
document.querySelector('#confirm').addEventListener('click', () => { document.querySelector('#toast').textContent = 'Design proposal · confirmation does not write transactions'; });
document.querySelector('#back').addEventListener('click', () => { document.querySelector('#toast').textContent = 'This proposal shows the Preview step'; });
if (query.get('embed') === '1') document.body.classList.add('embedded');
