'use client';

type Notify = (message: string, type: 'success' | 'info' | 'warning') => void;

// Drawing a sandboxed iframe with an HTML renderer produces a blank page.
// Use the system picker and stop the stream as soon as one frame is available.
export async function captureScreenshot(notify: Notify) {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    notify('Use Windows + Shift + S to capture this window.', 'info');
    return;
  }

  let stream: MediaStream | undefined;
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: { displaySurface: 'window' } });
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    if (!video.videoWidth || !video.videoHeight) throw new Error('No frame');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(video, 0, 0);
  } catch (error) {
    if (error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name)) {
      notify('Screenshot cancelled', 'info');
    } else {
      notify('No screenshot taken. Try Windows + Shift + S.', 'warning');
    }
    return;
  } finally {
    stream?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }

  canvas.toBlob(async blob => {
    if (!blob) return notify('Could not save the screenshot', 'warning');
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      notify('Screenshot copied', 'success');
    } catch {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'veil-' + Date.now() + '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      notify('Clipboard unavailable. Screenshot download requested.', 'info');
    }
  }, 'image/png');
}
