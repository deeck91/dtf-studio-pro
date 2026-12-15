(() => {
    'use strict';

    const element = id => document.getElementById(id);
    const info = element('enhInfo');
    const progress = element('enhProgress');
    const progressBox = element('enhProgressBox');
    const progressLabel = element('enhProgressLabel');
    const preview = element('enhPreview');
    const controls = ['enhLoad', 'enhCurrent', 'enhScale', 'enhProfile', 'enhNoise', 'enhSharp', 'enhContrast'];
    const resultButtons = ['enhAfter', 'enhDownload', 'enhApply'];
    const profiles = {logo: [10, 35, 0], photo: [30, 25, 0], drawing: [20, 40, 5]};
    const scales = [1, 2, 4, 8];
    let input = null;
    let editorSource = null;
    let output = null;
    let busy = false;

    function canvas(width, height) {
        const image = document.createElement('canvas');
        image.width = width;
        image.height = height;
        return image;
    }

    function show(image) {
        if (!image) return;
        const factor = Math.min(1, 1100 / image.width, 650 / image.height);
        preview.width = Math.max(1, Math.round(image.width * factor));
        preview.height = Math.max(1, Math.round(image.height * factor));
        preview.getContext('2d').drawImage(image, 0, 0, preview.width, preview.height);
    }

    function dimensions(scale) {
        return [input.width * scale, input.height * scale];
    }

    function withinLimit(width, height) {
        return width * height <= 16000000 && Math.max(width, height) <= 8192;
    }

    function describe() {
        if (!input) {
            info.textContent = 'Importe uma arte para começar.';
            return;
        }
        const scale = Number(element('enhScale').value);
        const [width, height] = dimensions(scale);
        const available = scales.filter(value => withinLimit(...dimensions(value)));
        if (!withinLimit(width, height)) {
            info.textContent = available.length
                ? 'A saída de ' + width + ' × ' + height + ' px excede o limite de 16 MP ou 8192 px por lado. Escolha ' + available.map(value => value + '×').join(' ou ') + '.'
                : 'A imagem excede o limite de 16 MP ou 8192 px por lado mesmo em 1×. Importe uma imagem menor.';
            return;
        }
        const cm = Number($('width').value) || 28;
        const dpi = Math.round(input.width * 2.54 / cm);
        info.textContent = 'Original: ' + input.width + ' × ' + input.height + ' px · ' + dpi +
            ' DPI na largura de ' + cm + ' cm · saída prevista: ' + width + ' × ' + height + ' px. Clique em Processar localmente.';
    }

    function updateButtons() {
        for (const id of controls) element(id).disabled = busy;
        for (const id of resultButtons) element(id).disabled = busy || !output;
        element('enhBefore').disabled = !input || busy;
        element('enhRun').disabled = busy || !input || !withinLimit(...dimensions(Number(element('enhScale').value)));
    }

    function setProgress(label, value) {
        progressBox.hidden = false;
        if (value === undefined) progress.removeAttribute('value');
        else progress.value = value;
        const text = value === undefined ? label : label + ' · ' + value + '%';
        if (progressLabel.textContent !== text) progressLabel.textContent = text;
    }

    function invalidateResult() {
        output = null;
        progressBox.hidden = true;
        show(input);
        describe();
        updateButtons();
    }

    function setInput(image, fromEditor = false) {
        const copy = canvas(image.width, image.height);
        copy.getContext('2d').drawImage(image, 0, 0);
        input = copy;
        editorSource = fromEditor ? image : null;
        invalidateResult();
    }

    element('enhOpen').onclick = () => {
        element('enhDialog').showModal();
        if (!busy && img && (!input || (editorSource && editorSource !== img))) setInput(img, true);
        updateButtons();
    };
    element('enhClose').onclick = () => element('enhDialog').close();
    element('enhCurrent').onclick = () => {
        if (img) setInput(img, true);
        else info.textContent = 'Abra uma arte no editor ou importe uma imagem aqui.';
    };
    element('enhLoad').onclick = () => element('enhFile').click();
    element('enhFile').onchange = async event => {
        const file = event.target.files[0];
        if (!file) return;
        busy = true;
        updateButtons();
        info.textContent = 'Carregando a imagem…';
        try {
            const bitmap = await createImageBitmap(file);
            try { setInput(bitmap); }
            finally { bitmap.close(); }
        } catch (error) {
            info.textContent = 'Não foi possível abrir a imagem. ' + error.message;
        } finally {
            event.target.value = '';
            busy = false;
            updateButtons();
        }
    };

    element('enhScale').onchange = invalidateResult;
    element('enhProfile').onchange = () => {
        const values = profiles[element('enhProfile').value];
        if (values) {
            [element('enhNoise').value, element('enhSharp').value, element('enhContrast').value] = values;
        }
        invalidateResult();
    };
    for (const id of ['enhNoise', 'enhSharp', 'enhContrast']) {
        element(id).oninput = () => {
            element('enhProfile').value = 'manual';
            invalidateResult();
        };
    }

    element('enhBefore').onclick = () => show(input);
    element('enhAfter').onclick = () => show(output);
    element('enhRun').onclick = async () => {
        if (busy || !input) return;
        const [width, height] = dimensions(Number(element('enhScale').value));
        if (!withinLimit(width, height)) {
            describe();
            return;
        }

        const noise = Number(element('enhNoise').value) / 100;
        const sharp = Number(element('enhSharp').value) / 100;
        const contrast = Number(element('enhContrast').value) / 100;
        const passes = [];
        if (noise) passes.push(['Reduzindo ruído', noise, 0]);
        if (sharp || contrast) passes.push(['Ajustando nitidez e contraste', -sharp, contrast]);

        busy = true;
        output = null;
        updateButtons();
        info.textContent = 'Aguarde a conclusão para exportar ou enviar para as retículas.';
        setProgress('Preparando a imagem…');
        try {
            await yieldToBrowser();
            const result = canvas(width, height);
            const context = result.getContext('2d', {willReadFrequently: true});
            context.imageSmoothingQuality = 'high';
            context.drawImage(input, 0, 0, width, height);
            if (passes.length) {
                const image = context.getImageData(0, 0, width, height);
                const original = new Uint8ClampedArray(image.data.length);
                for (const [index, [label, blend, adjustment]] of passes.entries()) {
                    original.set(image.data);
                    await filterRgb(original, image.data, width, height, blend, adjustment, rows => {
                        const percent = Math.floor(99 * (index + rows / height) / passes.length);
                        setProgress(label, percent);
                    });
                }
                context.putImageData(image, 0, 0);
            }
            setProgress('Finalizando a prévia', 99);
            await yieldToBrowser();
            show(result);
            output = result;
            setProgress('Processamento concluído', 100);
            const cm = Number($('width').value) || 28;
            const effectiveDpi = Math.round(width * 2.54 / cm);
            info.textContent = 'Pronto para enviar ou exportar. Resultado: ' + width + ' × ' + height +
                ' px · ' + effectiveDpi + ' DPI na largura de ' + cm + ' cm · transparência preservada.';
        } catch (error) {
            progressBox.hidden = true;
            info.textContent = 'Não foi possível processar a imagem. ' + error.message;
        } finally {
            busy = false;
            updateButtons();
        }
    };

    element('enhDownload').onclick = async () => {
        if (!output || busy) return;
        try {
            const blob = await new Promise(resolve => output.toBlob(resolve, 'image/png'));
            if (!blob) throw Error('A imagem está vazia.');
            const url = URL.createObjectURL(await dpi(blob));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'DTF_Enhance_300dpi.png';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch (error) {
            info.textContent = 'Não foi possível exportar o PNG. ' + error.message;
        }
    };

    element('enhApply').onclick = async () => {
        if (!output || busy || !confirm('Substituir a fonte do editor e reiniciar as máscaras?')) return;
        busy = true;
        updateButtons();
        info.textContent = 'Enviando a imagem para as retículas…';
        const previous = img;
        let next;
        try {
            next = await createImageBitmap(output);
            img = next;
            if (!resize()) throw Error('Reduza a largura de impressão no editor e tente novamente.');
            previous?.close();
            editorSource = next;
            info.textContent = 'Imagem enviada para as retículas.';
            element('enhDialog').close();
        } catch (error) {
            img = previous;
            next?.close();
            info.textContent = 'Não foi possível enviar. ' + error.message;
        } finally {
            busy = false;
            updateButtons();
        }
    };
    updateButtons();

    function yieldToBrowser() {
        return new Promise(resolve => setTimeout(resolve, 0));
    }

async function filterRgb(source, target, width, height, blend, contrast, onProgress) {
    const stride = width * 4;
    const offsets = [-4, 4, -stride, stride];
    const rowsPerBatch = Math.max(1, Math.floor(100000 / width));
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
        const rowsDone = y + 1;
        if (rowsDone % rowsPerBatch === 0 || rowsDone === height) {
            onProgress(rowsDone);
            await yieldToBrowser();
        }
    }
}

})();
