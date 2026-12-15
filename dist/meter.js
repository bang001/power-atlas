(() => {
  'use strict';
  const section = document.getElementById('pp-calibration');
  const get = name => section.querySelector('#ppcal-' + name);
  const start = get('start'), end = get('end'), seconds = get('seconds'), tokens = get('tokens');
  const match = get('match'), mean = get('mean'), error = get('error'), efficiency = get('eff'), status = get('status');
  const fmt = new Intl.NumberFormat('ko-KR', {maximumSignificantDigits: 5});
  const percentFmt = new Intl.NumberFormat('ko-KR', {maximumFractionDigits: 2, signDisplay:'exceptZero'});
  let model = null;
  let hasResult = false;
  let previousConfig = '';
  function draw() {
    const has = el => el.value !== '' && Number.isFinite(el.valueAsNumber);
    const readings = has(start) && has(end);
    const validReadings = readings && start.valueAsNumber >= 0 && end.valueAsNumber >= start.valueAsNumber;
    const durationValid = has(seconds) && seconds.valueAsNumber > 0;
    const energyWh = validReadings ? end.valueAsNumber - start.valueAsNumber : null;
    const observed = validReadings && durationValid ? 3.6 * energyWh / seconds.valueAsNumber : null;
    const tokenCount = tokens.valueAsNumber;
    const tokenValid = Number.isSafeInteger(tokenCount) && tokenCount >= 0;
    mean.textContent = Number.isFinite(observed) ? fmt.format(observed) + ' kW' : '—';
    efficiency.textContent = Number.isFinite(observed) && energyWh > 0 && tokenValid && tokenCount > 0
      ? fmt.format(3600 * energyWh / tokenCount) + ' J/tok' : '—';
    error.textContent = Number.isFinite(observed) && observed > 0 && model !== null && match.checked
      ? percentFmt.format(100 * (model - observed) / observed) + '%' : '—';
    const messages = [];
    if (readings && !validReadings) messages.push('누적값은 0 이상이며 종료값이 시작값 이상이어야 합니다.');
    if (has(seconds) && !durationValid) messages.push('측정 시간은 0보다 커야 합니다.');
    if (has(tokens) && !tokenValid) messages.push('출력 토큰 수는 0 이상의 정수로 입력해 주세요.');
    if (tokenValid && tokenCount === 0) messages.push('출력 토큰이 0개인 구간은 J/출력 토큰을 계산할 수 없습니다.');
    if (energyWh === 0 && tokenValid && tokenCount > 0) messages.push('누적 전력량 차분(ΔWh)이 0인 구간은 유효한 J/출력 토큰을 계산할 수 없습니다.');
    if (observed === 0 && match.checked) messages.push('실측 평균이 0 kW인 구간은 백분율 오차를 계산할 수 없습니다.');
    if (model !== null) messages.push('현재 모델의 랙 운전 전력은 ' + fmt.format(model) + ' kW AC입니다.');
    else if (hasResult) messages.push('현재 워크로드가 배치 불가 상태이거나 입력이 유효하지 않아 모델 랙 운전 전력과 비교할 수 없습니다.');
    status.textContent = messages.join(' ');
  }
  for (const input of [start, end, seconds, tokens]) {
    input.addEventListener('input', () => { match.checked = false; draw(); });
  }
  match.addEventListener('change', draw);
  window.addEventListener('powerplan:invalid', () => { hasResult=true; model=null; match.checked=false; previousConfig=''; draw(); });
  window.addEventListener('powerplan:result', event => {
    hasResult = true;
    const data = event.detail || {};
    const config = JSON.stringify(data);
    if (config !== previousConfig) match.checked = false;
    previousConfig = config;
    model = typeof data.rackOp === 'number' && Number.isFinite(data.rackOp) && data.rackOp >= 0 ? data.rackOp : null;
    draw();
  });
  draw();
})();
