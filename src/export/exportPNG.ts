import * as THREE from 'three';

/** Renders the current view at width×height (default 1920×1080) and returns a PNG data URL. */
export function exportPNG(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width = 1920, height = 1080): string {
  const size = gl.getSize(new THREE.Vector2());
  const pr = gl.getPixelRatio();
  const cam = camera.clone() as THREE.PerspectiveCamera | THREE.OrthographicCamera;
  if (cam instanceof THREE.PerspectiveCamera) { cam.aspect = width / height; }
  else { const h = (cam.top - cam.bottom) / 2; cam.left = -h * (width / height); cam.right = h * (width / height); }
  cam.updateProjectionMatrix();
  gl.setPixelRatio(1);
  gl.setSize(width, height, false);
  gl.render(scene, cam);
  const url = gl.domElement.toDataURL('image/png');
  gl.setPixelRatio(pr);
  gl.setSize(size.x, size.y, false);
  return url;
}

export function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = typeof data === 'string' && data.startsWith('data:') ? data : URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
}
