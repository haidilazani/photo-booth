document.addEventListener('DOMContentLoaded', () => {
    const video = document.getElementById('webcam');
    const overlay = document.getElementById('camera-overlay');
    const captureBtn = document.getElementById('capture-btn');
    const uploadInput = document.getElementById('upload-input');
    const uploadLabel = document.getElementById('upload-label');
    
    const reviewModal = document.getElementById('review-modal');
    const reviewImage = document.getElementById('review-image');
    const acceptBtn = document.getElementById('accept-btn');
    const retakeBtn = document.getElementById('retake-btn');

    const templateSelect = document.getElementById('template-select');
    const photoStrip = document.getElementById('photo-strip');
    const photoSlots = document.querySelectorAll('.photo-slot');
    
    const downloadBtn = document.getElementById('download-btn');
    const printBtn = document.getElementById('print-btn');
    const resetBtn = document.getElementById('reset-btn');
    const exportCanvas = document.getElementById('export-canvas');
    
    let stream = null;
    let currentPhotos = []; // array of Data URLs
    let pendingPhoto = null; // Data URL of the photo currently being reviewed
    
    // Initialize Camera
    async function initCamera() {
        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error("getUserMedia is not supported or requires HTTPS/localhost.");
            }
            stream = await navigator.mediaDevices.getUserMedia({ 
                video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } 
            });
            video.srcObject = stream;
            
            video.onloadedmetadata = async () => {
                try {
                    await video.play();
                } catch (e) {
                    console.error('Error playing video:', e);
                }
            };
        } catch (err) {
            console.error('Error accessing webcam:', err);
            overlay.innerHTML = '<p>' + err.message + '<br>Camera permission denied or unavailable.</p>';
            overlay.style.display = 'flex';
            captureBtn.disabled = true;
        }
    }
    
    initCamera();

    // Capture Photo
    captureBtn.addEventListener('click', () => {
        if (!stream) {
            alert('Camera stream not connected. Please upload a photo instead.');
            return;
        }
        
        if (video.videoWidth === 0 || video.videoHeight === 0) {
            alert('Camera is blocked, still loading, or unavailable in system preferences. Please wait a moment, or use the Upload Photo button.');
            return;
        }
        
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        
        // Mirror the image to match the webcam view
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        pendingPhoto = canvas.toDataURL('image/png');
        showReview(pendingPhoto);
    });

    // Upload Photo
    uploadInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                pendingPhoto = event.target.result;
                showReview(pendingPhoto);
            };
            reader.readAsDataURL(file);
        }
        // Reset input so the same file can be uploaded again if needed
        e.target.value = '';
    });

    // Show Review
    function showReview(src) {
        reviewImage.src = src;
        reviewModal.style.display = 'flex';
    }

    // Retake Photo
    retakeBtn.addEventListener('click', () => {
        pendingPhoto = null;
        reviewModal.style.display = 'none';
    });

    // Accept Photo
    acceptBtn.addEventListener('click', () => {
        if (currentPhotos.length < 3) {
            currentPhotos.push(pendingPhoto);
            updateStrip();
        }
        pendingPhoto = null;
        reviewModal.style.display = 'none';
        
        if (currentPhotos.length >= 3) {
            captureBtn.disabled = true;
            uploadInput.disabled = true;
            uploadLabel.style.pointerEvents = 'none';
            uploadLabel.style.opacity = '0.5';
            downloadBtn.disabled = false;
            printBtn.disabled = false;
        }
    });

    // Update Strip UI
    function updateStrip() {
        photoSlots.forEach((slot, index) => {
            if (currentPhotos[index]) {
                slot.style.backgroundImage = `url(${currentPhotos[index]})`;
            } else {
                slot.style.backgroundImage = 'none';
            }
        });
    }

    // Change Template
    templateSelect.addEventListener('change', (e) => {
        const theme = e.target.value;
        photoStrip.className = `photo-strip ${theme}`;
    });

    // Start Over
    resetBtn.addEventListener('click', () => {
        currentPhotos = [];
        updateStrip();
        captureBtn.disabled = false;
        uploadInput.disabled = false;
        uploadLabel.style.pointerEvents = 'auto';
        uploadLabel.style.opacity = '1';
        downloadBtn.disabled = true;
        printBtn.disabled = true;
        templateSelect.value = 'classic';
        photoStrip.className = 'photo-strip classic';
    });

    // Generate high-resolution canvas image for download/print
    async function generateCanvasImage() {
        const stripWidth = 600;
        const padding = 40;
        const gap = 30;
        const slotWidth = stripWidth - (padding * 2);
        // Using a 3:2 aspect ratio for landscape images inside the slot
        const slotHeight = slotWidth * (2 / 3); 
        const stripHeight = (padding * 2) + (slotHeight * 3) + (gap * 2);
        
        exportCanvas.width = stripWidth;
        exportCanvas.height = stripHeight;
        const ctx = exportCanvas.getContext('2d');
        
        const theme = templateSelect.value;
        let bgColor = '#ffffff';
        let slotBorderColor = 'transparent';
        let strokeWidth = 0;

        if (theme === 'dark') {
            bgColor = '#1c1c1e';
        } else if (theme === 'blueprint') {
            bgColor = '#003366';
            slotBorderColor = 'rgba(255,255,255,0.5)';
            strokeWidth = 4;
        }

        // Draw Background
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, stripWidth, stripHeight);
        
        for (let i = 0; i < 3; i++) {
            const y = padding + (i * (slotHeight + gap));
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(new Error(`Photo ${i + 1} could not be loaded.`));
                img.src = currentPhotos[i];
            });
            // Calculate Aspect Ratio Crop (Cover)
            const imgRatio = img.width / img.height;
            const slotRatio = slotWidth / slotHeight;
            let drawWidth = img.width;
            let drawHeight = img.height;
            let offsetX = 0;
            let offsetY = 0;

            if (imgRatio > slotRatio) {
                // Image is wider than slot
                drawWidth = img.height * slotRatio;
                offsetX = (img.width - drawWidth) / 2;
            } else {
                // Image is taller than slot
                drawHeight = img.width / slotRatio;
                offsetY = (img.height - drawHeight) / 2;
            }

            const cornerRadius = 24; // High-res radius for slots
            
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(padding + cornerRadius, y);
            ctx.lineTo(padding + slotWidth - cornerRadius, y);
            ctx.quadraticCurveTo(padding + slotWidth, y, padding + slotWidth, y + cornerRadius);
            ctx.lineTo(padding + slotWidth, y + slotHeight - cornerRadius);
            ctx.quadraticCurveTo(padding + slotWidth, y + slotHeight, padding + slotWidth - cornerRadius, y + slotHeight);
            ctx.lineTo(padding + cornerRadius, y + slotHeight);
            ctx.quadraticCurveTo(padding, y + slotHeight, padding, y + slotHeight - cornerRadius);
            ctx.lineTo(padding, y + cornerRadius);
            ctx.quadraticCurveTo(padding, y, padding + cornerRadius, y);
            ctx.closePath();
            ctx.clip();
            
            ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight, padding, y, slotWidth, slotHeight);
            ctx.restore();
            
            // Re-draw dashed border on top for blueprint
            if (theme === 'blueprint') {
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(padding + cornerRadius, y);
                ctx.lineTo(padding + slotWidth - cornerRadius, y);
                ctx.quadraticCurveTo(padding + slotWidth, y, padding + slotWidth, y + cornerRadius);
                ctx.lineTo(padding + slotWidth, y + slotHeight - cornerRadius);
                ctx.quadraticCurveTo(padding + slotWidth, y + slotHeight, padding + slotWidth - cornerRadius, y + slotHeight);
                ctx.lineTo(padding + cornerRadius, y + slotHeight);
                ctx.quadraticCurveTo(padding, y + slotHeight, padding, y + slotHeight - cornerRadius);
                ctx.lineTo(padding, y + cornerRadius);
                ctx.quadraticCurveTo(padding, y, padding + cornerRadius, y);
                ctx.closePath();
                ctx.strokeStyle = slotBorderColor;
                ctx.lineWidth = strokeWidth;
                ctx.setLineDash([15, 15]);
                ctx.stroke();
                ctx.restore();
            }
        }
        return exportCanvas.toDataURL('image/png');
    }

    // Download Strip
    downloadBtn.addEventListener('click', async () => {
        if (currentPhotos.length < 3) return;
        let dataURL;
        try {
            dataURL = await generateCanvasImage();
        } catch (err) {
            alert(err.message);
            return;
        }
        const theme = templateSelect.value;
        const link = document.createElement('a');
        link.download = `photo-strip-${theme}.png`;
        link.href = dataURL;
        link.click();
    });

    // Print Strip
    printBtn.addEventListener('click', async () => {
        if (currentPhotos.length < 3) return;
        // Open synchronously within the click so popup blockers allow it
        const printWindow = window.open('', '_blank');
        if (!printWindow) {
            alert('Pop-up blocked. Please allow pop-ups for this page to print.');
            return;
        }
        let dataURL;
        try {
            dataURL = await generateCanvasImage();
        } catch (err) {
            printWindow.close();
            alert(err.message);
            return;
        }
        printWindow.document.write(`
            <html>
                <head>
                    <title>Print Photo Strip</title>
                    <style>
                        body { margin: 0; display: flex; justify-content: center; align-items: center; min-height: 100vh; background: #fff; }
                        img { max-width: 100%; max-height: 100vh; object-fit: contain; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
                        @media print {
                            body { background: none; display: block; }
                            img { display: block; width: auto; height: 100vh; margin: 0 auto; box-shadow: none; }
                        }
                    </style>
                </head>
                <body>
                    <img src="${dataURL}" onload="window.print(); window.close();" />
                </body>
            </html>
        `);
        printWindow.document.close();
    });
});
