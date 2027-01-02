import * as THREE from "three";

/** Metres the camera moves before the scenery is looked through again. */
const CHECK_DISTANCE = 12;

interface Piece {
  object: THREE.Object3D;
  middle: THREE.Vector3;
  radius: number;
}

/**
 * Everything that stands still. Three.js would place thousands of objects and test each against the view in every
 * frame. Add all of it first, then call `settle` once.
 */
export class Scenery extends THREE.Group {
  private readonly pieces: Piece[] = [];
  private readonly checkedFrom = new THREE.Vector3(Infinity, Infinity, Infinity);
  private checkedReach = 0;
  private isSettled = false;

  settle(): void {
    this.updateMatrixWorld(true);
    this.isSettled = true;
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere();
    for (const group of this.children) {
      for (const object of group.children.length > 0 ? group.children : [group]) {
        if (!object.visible || box.setFromObject(object).isEmpty()) continue;
        box.getBoundingSphere(sphere);
        this.pieces.push({ object, middle: sphere.center.clone(), radius: sphere.radius });
      }
    }
  }

  /** Leaves out what lies further away than `reach`. */
  showAround(camera: THREE.Vector3, reach: number): void {
    if (reach === this.checkedReach && camera.distanceTo(this.checkedFrom) < CHECK_DISTANCE) return;
    this.checkedFrom.copy(camera);
    this.checkedReach = reach;
    for (const { object, middle, radius } of this.pieces) {
      object.visible = camera.distanceTo(middle) < reach + radius + CHECK_DISTANCE;
    }
  }

  override updateMatrixWorld(force?: boolean): void {
    if (!this.isSettled) super.updateMatrixWorld(force);
  }
}
