import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { drawPutuSign, extractPutuParts, PUTU_SIGN_TEXT } from "./putu-view";

const piece = (materialName: string) => {
  const material = new THREE.MeshStandardMaterial();
  material.name = materialName;
  return new THREE.Mesh(new THREE.BoxGeometry(), material);
};

test("extractPutuParts splits cart, glass, putu_stock and vendor groups", () => {
  const root = new THREE.Group();
  const cart = new THREE.Group();
  cart.name = "cart";
  cart.add(piece("wood"), piece("glass"));
  const stock = new THREE.Group();
  stock.name = "putu_stock";
  stock.add(piece("putu"));
  const vendor = new THREE.Group();
  vendor.name = "vendor";
  vendor.add(piece("shirt"));
  root.add(cart, stock, vendor);

  const parts = extractPutuParts(root);
  expect(parts.cart.children).toHaveLength(2);
  expect(parts.putuStock.children).toHaveLength(1);
  expect(parts.vendor.children).toHaveLength(1);
  expect(parts.shadowCasters).toHaveLength(3);
});

test("drawPutuSign draws kue putu artwork and the requested sign text", () => {
  const texts: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    roundRect: vi.fn(),
    moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn((text: string) => texts.push(text)),
  } as unknown as CanvasRenderingContext2D;

  drawPutuSign(ctx, 1024, 424);
  expect(PUTU_SIGN_TEXT).toBe("putu ne dewe di dol");
  expect(texts.join(" ")).toContain("putu ne dewe");
  expect(texts.join(" ")).toContain("di dol");
});
