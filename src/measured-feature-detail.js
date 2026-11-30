import { alignedPoint, frameBasis, workspaceFrame } from './alignment.js';
import { formatInches, millimetersPerInch } from './calibration.js';
import { vector } from './datum-features.js';
import { angleReadout, featureStatistics, featureTypes, planarAxes, planeRectangle } from './feature-fit.js';
import { icon } from './icons.js';
import { cmmOrigin } from './machine.js';
import { editMeasuredFeature, featureName, fitFeature } from './measured-features.js';

const dims = ['x','y','z'];
const deg = 180 / Math.PI;
const fixed = value => (Math.abs(value) < .0000005 ? 0 : value).toFixed(6);
const fmt = (value, unit='in') => value == null ? '—' : unit === 'in' ? formatInches(value) : fixed(value);

function properties(fit, frame, zero) {
  if (!fit) return [];
  const location = alignedPoint(fit.center,frame,zero);
  const direction = vector(alignedPoint(fit.axis,frame,false));
  const angles = angleReadout(direction);
  const rows = dims.map(axis=>({key:axis,label:axis.toUpperCase(),value:location[axis]}));
  rows.push({key:'a1',...angles.a1,unit:'°'}, {key:'a2',...angles.a2,unit:'°'});
  if (fit.type === 'plane') {
    const main = dims.indexOf(angles.axis[1].toLowerCase());
    const axes = frameBasis(frame);
    const [u,v]=planarAxes(fit.axis,vector(axes[main===0?1:0]));
    const box=planeRectangle(fit.measured,fit.center,u,v);
    if (box) rows.push(
      {key:'length',label:'Length 1',value:box.length},
      {key:'width',label:'Length 2',value:box.width},
      {key:'start',label:'Start angle',value:box.angle*deg,unit:'°'},
    );
  } else if (fit.type === 'line') {
    const spans=fit.measured.map(point=>vector(point).sub(fit.center).dot(fit.axis));
    rows.push({key:'length',label:'Sampled length',value:Math.max(...spans)-Math.min(...spans)});
  } else if (fit.radius) {
    rows.push({key:'diameter',label:fit.type==='cone'?'Diameter at center':'Diameter',value:2*fit.radius});
    if (fit.type!=='circle') rows.push({key:'length',label:'Axial span',value:fit.range[1]-fit.range[0]});
    if (fit.type==='cone') {
      const thresholds=fit.range.map(level=>2*(fit.radius+level*fit.slope));
      rows.push({key:'small',label:'Small diameter',value:Math.min(...thresholds)},
        {key:'large',label:'Large diameter',value:Math.max(...thresholds)},
        {key:'included',label:'Included angle',value:2*deg*Math.atan(Math.abs(fit.slope)),unit:'°'});
    }
  }
  return rows;
}

export function measuredFeatureLayout() {
  return `<dialog id="measured-feature-dialog" aria-labelledby="measured-feature-title">
    <form id="measured-feature-form">
      <header class="base-alignment-head">
        <div><span id="mf-icon"></span><h2 id="measured-feature-title">Measured feature</h2></div>
        <button type="button" class="icon-button" id="mf-close" aria-label="Close measured feature">${icon('cross')}</button>
      </header>
      <div class="mf-body">
        <div class="mf-identity">
          <label class="mf-name">Feature name<input id="mf-name" maxlength="64" required></label>
          <label>Alignment<select id="mf-reference" aria-label="Feature alignment"><option value="machine">CMM coordinates</option><option value="base">Base Alignment</option></select></label>
          <label>Clearance group<select id="mf-clearance" aria-label="Feature clearance group"><option value="">Automatic</option>${['+X','-X','+Y','-Y','+Z','-Z'].map(key=>`<option>${key}</option>`).join('')}</select></label>
        </div>
        <nav class="mf-tabs" aria-label="Feature detail views">
          <button type="button" data-mf-tab="geometry" aria-pressed="true">Geometry</button>
          <button type="button" data-mf-tab="strategy" aria-pressed="false">Strategy</button>
          <button type="button" data-mf-tab="evaluation" aria-pressed="false">Evaluation</button>
        </nav>
        <section data-mf-panel="geometry">
          <div class="mf-geometry-meta"><span id="mf-axis"></span><button id="mf-copy" type="button">Use actual as nominal</button></div>
          <table class="mf-values">
            <thead><tr><th scope="col">Property</th><th scope="col">Nominal</th><th scope="col">Actual</th><th scope="col">± Tolerance</th></tr></thead>
            <tbody id="mf-values"></tbody>
          </table>
          <div class="mf-statistics">
            <label>Sigma (in)<output id="mf-sigma"></output></label>
            <label>Form (in)<output id="mf-form"></output></label>
            <label>Points<output id="mf-count"></output></label>
            <label>Min (in)<output id="mf-min"></output></label>
            <label>Min point<output id="mf-minPoint"></output></label>
            <label>Max (in)<output id="mf-max"></output></label>
            <label>Max point<output id="mf-maxPoint"></output></label>
          </div>
          <details class="mf-comment"><summary>Comment</summary><textarea id="mf-comment" rows="2" maxlength="640" aria-label="Feature comment"></textarea></details>
        </section>
        <section data-mf-panel="strategy" hidden>
          <p>Discrete probing · XYZ in inches</p>
          <div class="mf-scroll"><table class="mf-values"><thead><tr><th>Point</th><th>X</th><th>Y</th><th>Z</th><th>I / J / K</th></tr></thead><tbody id="mf-samples"></tbody></table></div>
        </section>
        <section data-mf-panel="evaluation" hidden>
          <p id="mf-eval-note"></p>
          <div class="mf-scroll"><table class="mf-values"><thead><tr><th>Point</th><th>Residual (in)</th></tr></thead><tbody id="mf-residuals"></tbody></table></div>
        </section>
      </div>
      <footer class="base-alignment-footer"><p id="mf-status" role="status"></p><div><button id="mf-ok" type="submit">OK</button><button id="mf-reset" type="button">Reset</button></div></footer>
    </form>
  </dialog>`;
}

export function setupMeasuredFeature(machine,onEdit) {
  const dialog=document.querySelector('#measured-feature-dialog');
  const $=(id)=>dialog.querySelector('#mf-'+id);
  let plan,record,fit,frame,rows,reference;
  const tabs=[...dialog.querySelectorAll('[data-mf-tab]')];
  function tab(which) {
    for (const button of tabs) button.setAttribute('aria-pressed',String(button.dataset.mfTab===which));
    for (const panel of dialog.querySelectorAll('[data-mf-panel]')) panel.hidden=panel.dataset.mfPanel!==which;
  }
  for (const button of tabs) button.addEventListener('click',()=>tab(button.dataset.mfTab));

  function compare(row) {
    const nominal=$('values').querySelector(`[data-nominal="${row.key}"]`).valueAsNumber;
    const tolerance=$('values').querySelector(`[data-tolerance="${row.key}"]`).valueAsNumber;
    const value=$('values').querySelector(`[data-actual="${row.key}"]`);
    const enabled=Number.isFinite(nominal)&&Number.isFinite(tolerance)&&tolerance>=0;
    const actual=row.unit ? row.value : row.value/millimetersPerInch;
    const pass=Math.abs(actual-nominal)<=tolerance+1e-8;
    value.dataset.toleranceState=enabled?pass?'pass':'fail':'';
    if (enabled) value.title=pass?'Within tolerance':'Outside tolerance';
    else value.removeAttribute('title');
  }

  function fill(selected,nominal,tolerances) {
    reference=selected;
    frame=selected==='base'?workspaceFrame(plan,machine.part):cmmOrigin;
    const zero=selected==='base'?plan.alignment.zero:true;
    rows=properties(fit,frame,zero);
    $('axis').textContent=fit?`Space axis ${angleReadout(vector(alignedPoint(fit.axis,frame,false))).axis}`:'Geometry pending';
    $('copy').disabled=!fit;
    $('values').innerHTML=rows.map(row=>`<tr>
      <th scope="row">${row.label} <small>${row.unit??'in'}</small></th>
      <td><input type="number" step="any" inputmode="none" data-nominal="${row.key}" aria-label="Nominal ${row.label}" value="${nominal[row.key]??''}"></td>
      <td><output data-actual="${row.key}" aria-label="Actual ${row.label}">${fmt(row.value,row.unit)}</output></td>
      <td><input type="number" step="any" min="0" inputmode="none" data-tolerance="${row.key}" aria-label="Tolerance ${row.label}" value="${tolerances[row.key]??''}"></td></tr>`).join('');
    for(const row of rows) compare(row);
    const stats=featureStatistics(fit);
    for (const key of ['sigma','form','min','max']) $(key).value=fmt(stats?.[key]);
    for (const key of ['minPoint','maxPoint']) $(key).value=stats?.[key]??'—';
    $('count').value=fit?.count??record.points.length;
    const contacts=record.points.map(index=>plan.surfacePoints[index]).filter(Boolean);
    $('samples').innerHTML=contacts.map((point,index)=>{
      const xyz=alignedPoint(point,frame,zero), ijk=alignedPoint(point.normal,frame,false);
      return `<tr><th>${index+1}</th>${dims.map(axis=>`<td>${fmt(xyz[axis])}</td>`).join('')}<td>${dims.map(axis=>fixed(ijk[axis])).join(' ')}</td></tr>`;
    }).join('');
    $('eval-note').textContent=stats?'Gaussian least-squares fit. Form is the spread of the residuals.':
      fit?.type==='point'?'A single touch has no form result.':fit?`Probe more than ${featureTypes[fit.type].minimum} distinct points to calculate form.`:'No stable geometry has been identified.';
    $('residuals').innerHTML=stats?fit.residuals.map((residual,index)=>`<tr><th>${fit.unique[index].index+1}</th><td>${fmt(residual)}</td></tr>`).join(''):'';
    $('status').textContent=fit?.provisional?`${fit.count} points on the first level. Continue probing at the second level.`:
      !record.points.length && record.strategy?.length ? 'No actuals. Use Execute to run the recorded strategy.' :
      !fit?'Touches are saved. Add points on one surface for a stable fit.':'';
  }

  function reset() {
    $('name').value=featureName(plan,record);
    $('comment').value=record.comment??'';
    const base=Boolean(workspaceFrame(plan,machine.part));
    $('reference').options[1].disabled=!base;
    const selected=record.reference==='base'&&base||!record.reference&&base?'base':'machine';
    $('reference').value=selected;
    $('clearance').value=record.clearance??'';
    fill(selected,selected===record.reference?record.nominal??{}:{},record.tolerances??{});
  }
  $('reference').addEventListener('change',()=>fill($('reference').value,
    $('reference').value===record.reference?record.nominal??{}:{},record.tolerances??{}));
  $('values').addEventListener('input',event=>{
    const row=rows.find(row=>row.key===(event.target.dataset.nominal??event.target.dataset.tolerance));
    if(row)compare(row);
  });
  $('copy').addEventListener('click',()=>{
    for(const row of rows){
      $('values').querySelector(`[data-nominal="${row.key}"]`).value=fmt(row.value,row.unit);
      compare(row);
    }
  });
  $('reset').addEventListener('click',reset);
  $('close').addEventListener('click',()=>dialog.close());
  dialog.querySelector('form').addEventListener('submit',event=>{
    event.preventDefault();
    const values=type=>Object.fromEntries([...$('values').querySelectorAll(`[data-${type}]`)]
      .filter(input=>Number.isFinite(input.valueAsNumber)).map(input=>[input.dataset[type],input.valueAsNumber]));
    const name=$('name').value.trim();
    if(!name){$('name').focus();return;}
    editMeasuredFeature(plan,record.id,{ name,comment:$('comment').value,reference,clearance:$('clearance').value,
      nominal:rows.length ? values('nominal') : record.nominal, tolerances:rows.length ? values('tolerance') : record.tolerances });
    onEdit();
    dialog.close();
  });
  return { get openId() { return dialog.open ? record?.id : undefined; }, open(current,id,panel='geometry',focus) {
    const next=current.measuredFeatures?.find(record=>record.id===id);
    if(!next||dialog.open)return;
    plan=current;
    record=next;
    fit=fitFeature(plan,record);
    $('icon').innerHTML=icon(featureTypes[fit?.type]?.glyph??'target');
    dialog.querySelector('h2').textContent=featureTypes[fit?.type]?.name??'Measured feature';
    tab(panel);
    reset();
    dialog.showModal();
    if (focus) $(focus).focus();
  } };
}
