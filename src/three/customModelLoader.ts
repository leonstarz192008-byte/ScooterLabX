import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();

export async function parseGlbFromBytes(
  bytes: ArrayBuffer,
  resourcePath = ''
): Promise<THREE.Group> {
  return new Promise<THREE.Group>((resolve, reject) => {
    gltfLoader.parse(
      bytes.slice(0),
      resourcePath,
      (gltf) => {
        const scene = gltf.scene || gltf.scenes[0];
        if (!scene) {
          reject(new Error('Keine 3D-Szene in der Datei gefunden.'));
          return;
        }
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        resolve(scene);
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('3D-Modell konnte nicht gelesen werden (.glb/.gltf).'));
      }
    );
  });
}

/**
 * Normalizes any loaded 3D scooter GLB/glTF onto the exact ScooterLab X chassis coordinate frame:
 * Rear tire contact at (0, 0, 0), riding forward toward +X, length scaled to match wheelbase.
 */
export function fitScooterModelToChassis(
  rawModel: THREE.Group,
  wheelbase: number
): THREE.Group {
  const wrapper = new THREE.Group();
  const model = rawModel.clone(true);
  wrapper.add(model);

  const box1 = new THREE.Box3().setFromObject(model);
  const size1 = new THREE.Vector3();
  box1.getSize(size1);

  // Many web 3D vehicles face +Z or -Z; rotate longest horizontal axis onto +X
  if (size1.z > size1.x * 1.1) {
    model.rotation.y = Math.PI / 2;
    wrapper.updateMatrixWorld(true);
  }

  const box2 = new THREE.Box3().setFromObject(model);
  const size2 = new THREE.Vector3();
  const center2 = new THREE.Vector3();
  box2.getSize(size2);
  box2.getCenter(center2);

  const targetLength = Math.max(1.55, wheelbase + 0.56);
  const scale = size2.x > 0.001 ? targetLength / size2.x : 1.0;
  model.scale.multiplyScalar(scale);
  wrapper.updateMatrixWorld(true);

  const box3 = new THREE.Box3().setFromObject(model);
  const center3 = new THREE.Vector3();
  box3.getCenter(center3);

  // Align bottom flush on y = 0, center lateral Z at 0, and center longitudinally at wheelbase * 0.48
  model.position.x += wheelbase * 0.48 - center3.x;
  model.position.y -= box3.min.y;
  model.position.z -= center3.z;

  return wrapper;
}

/**
 * Normalizes any loaded 3D exhaust GLB/glTF onto the right-side cylinder/rear-wheel mount anchor.
 */
export function fitExhaustModelToMount(
  rawModel: THREE.Group,
  rearAxleY: number,
  isMoped: boolean
): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const wrapper = new THREE.Group();
  const model = rawModel.clone(true);
  wrapper.add(model);

  const box1 = new THREE.Box3().setFromObject(model);
  const size1 = new THREE.Vector3();
  box1.getSize(size1);
  if (size1.z > size1.x * 1.1) {
    model.rotation.y = Math.PI / 2;
    wrapper.updateMatrixWorld(true);
  }

  const box2 = new THREE.Box3().setFromObject(model);
  const size2 = new THREE.Vector3();
  box2.getSize(size2);
  const maxDim = Math.max(size2.x, size2.y, size2.z, 0.001);
  const targetLen = isMoped ? 0.64 : 0.62;
  model.scale.multiplyScalar(targetLen / maxDim);
  wrapper.updateMatrixWorld(true);

  const box3 = new THREE.Box3().setFromObject(model);
  const center3 = new THREE.Vector3();
  box3.getCenter(center3);

  model.position.x += 0.14 - center3.x;
  model.position.y += (isMoped ? rearAxleY + 0.34 : rearAxleY + 0.04) - center3.y;
  model.position.z += 0.175 - center3.z;
  wrapper.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wrapper);
  const tipLocal = new THREE.Vector3(finalBox.min.x, finalBox.max.y * 0.72, 0.18);

  return { group: wrapper, tipLocal };
}
