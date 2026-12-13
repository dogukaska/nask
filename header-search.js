// One search affordance per screen. Keep a nonempty query visible until explicitly cleared.
export function bindHeaderSearch(button, strip, inputs, openGlobal) {
  let active=null, expanded=false, mode=null;
  function draw(){
    button.hidden=mode===null;
    for(const input of inputs)input.hidden=input!==active;
    strip.hidden=!active||!expanded;
    if(active){
      button.setAttribute('aria-controls',strip.id);
      button.setAttribute('aria-expanded',String(expanded));
      button.removeAttribute('aria-haspopup');
      button.setAttribute('aria-label',expanded?'Aramayı kapat ve temizle':active.getAttribute('aria-label')||'Ara');
    }else{
      button.removeAttribute('aria-expanded');
      if(mode==='global'){button.setAttribute('aria-controls','global-search');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-label','Tüm kayıtları ara');}
      else {button.removeAttribute('aria-controls');button.removeAttribute('aria-haspopup');}
    }
    button.title=button.getAttribute('aria-label')||'Ara';
  }
  function close(){
    if(!active)return;
    if(active.value){active.value='';active.dispatchEvent(new Event('input',{bubbles:true}));}
    expanded=false;draw();button.focus();
  }
  button.onclick=()=>{
    if(mode==='global'){openGlobal?.();return;}
    if(!active)return;
    if(expanded){close();return;}
    expanded=true;draw();active.focus();
  };
  for(const input of inputs)input.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&active===input&&expanded){event.preventDefault();close();}
  });
  return {
    show(next){
      if(next!==mode){mode=next;active=inputs.includes(next)?next:null;expanded=Boolean(active?.value);}
      draw();
    },
    reset(){for(const input of inputs)input.value='';expanded=false;draw();}
  };
}
