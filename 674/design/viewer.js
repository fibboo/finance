const query = new URLSearchParams(location.search);
const variant = document.querySelector('#variant');
const theme = document.querySelector('#theme');
const frame = document.querySelector('#screen');
let device = query.get('device') === 'desktop' ? 'desktop' : 'phone';
variant.value = ['0','1','2'].includes(query.get('variant')) ? query.get('variant') : '2';
theme.value = query.get('theme') === 'light' ? 'light' : 'dark';
function update() {
 document.body.dataset.device = device;
 document.documentElement.dataset.theme = theme.value;
 document.querySelector('#phone').setAttribute('aria-pressed', String(device === 'phone'));
 document.querySelector('#desktop').setAttribute('aria-pressed', String(device === 'desktop'));
 document.querySelector('#dimensions').textContent = device === 'phone' ? '390 × 824' : '1280 × 940';
 frame.title = device === 'phone' ? 'Мобильный макет Preview' : 'Десктопный макет Preview';
 frame.src = `screen.html?variant=${variant.value}&theme=${theme.value}&embed=1`;
 history.replaceState(null,'',`?device=${device}&variant=${variant.value}&theme=${theme.value}`);
}
document.querySelector('#phone').addEventListener('click', () => {device='phone';update();});
document.querySelector('#desktop').addEventListener('click', () => {device='desktop';update();});
variant.addEventListener('change',update);
theme.addEventListener('change',update);
update();
