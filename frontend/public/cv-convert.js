/* FFmpeg.wasm @ffmpeg/core 0.12.10, https://github.com/ffmpegwasm/ffmpeg.wasm */
self.onmessage=async ({data:file})=>{
    try{
        importScripts('/cv-core.js');
        const response=await fetch('/cv-core.bin');
        if(!response.ok)throw Error('Không tải được bộ giải mã.');
        const binary=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        const ff=await createFFmpegCore({wasmBinary:new Uint8Array(binary)});
        ff.FS.writeFile('input.ps',new Uint8Array(await file.arrayBuffer()));
        ff.setProgress(({progress})=>{if(progress>0&&progress<=1)self.postMessage({progress:Math.round(progress*100)});});
        const rc=ff.exec('-protocol_whitelist','file','-f','mpeg','-i','input.ps','-an','-c:v','libx264','-preset','ultrafast','-crf','19','-pix_fmt','yuv420p','-fs','160M','output.mp4');
        if(rc)throw Error('Không giải mã được tệp camera.');
        const data=ff.FS.readFile('output.mp4');
        if(data.length>=159*1024*1024)throw Error('Video quá dài. Hãy dùng chế độ theo lô.');
        self.postMessage({data},[data.buffer]);
    }catch(error){self.postMessage({error:error.message});}
};
