(()=>{'use strict';let input=null,output=null,busy=false;const E=id=>document.getElementById(id), preview=E('enhPreview'), info=E('enhInfo');function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}function show(im){if(!im)return;const f=Math.min(1,1100/im.width,650/im.height);preview.width=Math.max(1,Math.round(im.width*f));preview.height=Math.max(1,Math.round(im.height*f));preview.getContext('2d').drawImage(im,0,0,preview.width,preview.height)}function describe(){if(!input)return;let w=input.width,h=input.height,k=+E('enhScale').value,cm=+$('width').value||28;info.textContent=`Original: ${w} × ${h} px · ${Math.round(w*2.54/cm)} DPI na largura de ${cm} cm · saída prevista: ${w*k} × ${h*k} px`; }function setInput(im){const copy=canvas(im.width,im.height);copy.getContext('2d').drawImage(im,0,0);input=copy;output=null;show(copy);describe()}E('enhOpen').onclick=()=>{E('enhDialog').showModal();if(!input&&img)setInput(img)};E('enhClose').onclick=()=>E('enhDialog').close();E('enhCurrent').onclick=()=>img?setInput(img):alert('Abra uma arte no editor.');E('enhLoad').onclick=()=>E('enhFile').click();E('enhFile').onchange=async e=>{try{if(e.target.files[0]){const bitmap=await createImageBitmap(e.target.files[0]);try{setInput(bitmap)}finally{bitmap.close()}}}catch(err){info.textContent=err.message}e.target.value=''};E('enhScale').onchange=describe;E('enhProfile').onchange=()=>{const p={logo:[10,35,0],photo:[30,25,0],drawing:[20,40,5]}[E('enhProfile').value];if(p)for(const [i,k] of ['Noise','Sharp','Contrast'].entries())E('enh'+k).value=p[i]};for(const k of ['Noise','Sharp','Contrast'])E('enh'+k).oninput=()=>E('enhProfile').value='manual';E('enhBefore').onclick=()=>show(input);E('enhAfter').onclick=()=>show(output);E('enhRun').onclick=async()=>{if(busy||!input)return;let source=input,k=+E('enhScale').value,w=source.width*k,h=source.height*k;if(w*h>16000000||Math.max(w,h)>8192){info.textContent='Limite de segurança: 16 MP e 8192 px por lado. Escolha uma ampliação menor.';return}busy=true;E('enhRun').disabled=true;info.textContent='Processando localmente…';try{await new Promise(r=>setTimeout(r,30));const c=canvas(w,h),g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(source,0,0,w,h);let im=g.getImageData(0,0,w,h),d=im.data,noise=+E('enhNoise').value/100,sharp=+E('enhSharp').value/100,contrast=+E('enhContrast').value/100;const orig=new Uint8ClampedArray(d);if(noise) await filterRgb(orig,d,w,h,noise,0);
if(sharp||contrast){
    const cleaned=noise?new Uint8ClampedArray(d):orig;
    await filterRgb(cleaned,d,w,h,-sharp,contrast);
}g.putImageData(im,0,0);if(input!==source)return;output=c;show(c);info.textContent=`Resultado: ${w} × ${h} px · ${Math.round(w*2.54/(+$('width').value||28))} DPI efetivos na largura escolhida · alfa preservado após ampliação.`}catch(err){info.textContent='Erro: '+err.message}finally{busy=false;E('enhRun').disabled=false}};E('enhDownload').onclick=()=>{if(!output||busy)return alert('Processe a arte primeiro.');output.toBlob(async b=>{let url=URL.createObjectURL(await dpi(b)),a=document.createElement('a');a.href=url;a.download='DTF_Enhance_300dpi.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)},'image/png')};E('enhApply').onclick=async()=>{if(!output||busy)return alert('Processe a arte primeiro.');if(!confirm('Substituir a fonte do editor e reiniciar máscaras?'))return;const next=await createImageBitmap(output),previous=img;img=next;if(resize()){previous?.close();E('enhDialog').close()}else{img=previous;next.close();info.textContent='A arte melhorada excede o limite do editor na largura escolhida.'}};})();
async function filterRgb(source, target, width, height, blend, contrast) {
    const stride = width * 4;
    const offsets = [-4, 4, -stride, stride];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * stride + x * 4;
            const opacity = source[i + 3];
            if (!opacity) continue;

            const red = source[i], green = source[i + 1], blue = source[i + 2];
            let weight = opacity, r = red * opacity, g = green * opacity, b = blue * opacity;
            if (blend) for (let direction = 0; direction < offsets.length; direction++) {
                if ((direction === 0 && x === 0) || (direction === 1 && x === width - 1) ||
                    (direction === 2 && y === 0) || (direction === 3 && y === height - 1)) continue;
                const j = i + offsets[direction];
                const alpha = source[j + 3];
                if (!alpha || Math.abs(source[j] - red) + Math.abs(source[j + 1] - green) +
                    Math.abs(source[j + 2] - blue) > 100) continue;
                weight += alpha;
                r += source[j] * alpha;
                g += source[j + 1] * alpha;
                b += source[j + 2] * alpha;
            }
            target[i] = (red + blend * (r / weight - red) - 128) * (1 + contrast) + 128;
            target[i + 1] = (green + blend * (g / weight - green) - 128) * (1 + contrast) + 128;
            target[i + 2] = (blue + blend * (b / weight - blue) - 128) * (1 + contrast) + 128;
        }
        if (y % 128 === 127) await new Promise(resolve => setTimeout(resolve, 0));
    }
}
