// three.js scene components (landing / portal decorations). Loaded lazily from App.tsx so the
// ~600 KB three.js library is not part of the main bundle.
import { useEffect, useRef } from "react";
import * as THREE from "three";

/* ---------------------------------------------------------------
   THREE.JS 3D GRAPHICS COMPONENTS
---------------------------------------------------------------- */

export function NetworkGraphic() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let width = mount.clientWidth || 400;
    let height = mount.clientHeight || 400;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    camera.position.set(0, 0, 6.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const group = new THREE.Group();
    scene.add(group);

    const NODE_COUNT = 30;
    const radius = 2.3;
    const positions: THREE.Vector3[] = [];
    for (let i = 0; i < NODE_COUNT; i++) {
      const phi = Math.acos(-1 + (2 * i) / NODE_COUNT);
      const theta = Math.sqrt(NODE_COUNT * Math.PI) * phi;
      positions.push(
        new THREE.Vector3(
          radius * Math.cos(theta) * Math.sin(phi),
          radius * Math.sin(theta) * Math.sin(phi),
          radius * Math.cos(phi)
        )
      );
    }

    const brass = new THREE.Color("#F59E0B");
    const moss = new THREE.Color("#06B6D4");
    const nodeGeo = new THREE.SphereGeometry(0.065, 16, 16);
    const nodeMeshes: THREE.Mesh[] = [];
    positions.forEach((pos, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? moss : brass });
      const mesh = new THREE.Mesh(nodeGeo, mat);
      mesh.position.copy(pos);
      group.add(mesh);
      nodeMeshes.push(mesh);
    });

    const lineMat = new THREE.LineBasicMaterial({ color: "#06B6D4", transparent: true, opacity: 0.45 });
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        if (positions[i].distanceTo(positions[j]) < 1.35) {
          const geo = new THREE.BufferGeometry().setFromPoints([positions[i], positions[j]]);
          group.add(new THREE.Line(geo, lineMat));
        }
      }
    }

    let raf: number;
    const startTime = performance.now();
    const animate = () => {
      const t = (performance.now() - startTime) * 0.001;
      group.rotation.y = t * 0.22;
      group.rotation.x = Math.sin(t * 0.3) * 0.18;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    animate();

    const handleResize = () => {
      if (!mount) return;
      width = mount.clientWidth || width;
      height = mount.clientHeight || height;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", handleResize);
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      nodeGeo.dispose();
      nodeMeshes.forEach((m) => (m.material as THREE.Material).dispose());
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

export function ParticleField({ count = 120, colorA = "#F59E0B", colorB = "#06B6D4" }: { count?: number; colorA?: string; colorB?: string }) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let width = mount.clientWidth || 400;
    let height = mount.clientHeight || 300;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 50);
    camera.position.z = 8;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const geo = new THREE.BufferGeometry();
    const posArr = new Float32Array(count * 3);
    const colorArr = new Float32Array(count * 3);
    const cA = new THREE.Color(colorA);
    const cB = new THREE.Color(colorB);
    for (let i = 0; i < count; i++) {
      posArr[i * 3] = (Math.random() - 0.5) * 13;
      posArr[i * 3 + 1] = (Math.random() - 0.5) * 8;
      posArr[i * 3 + 2] = (Math.random() - 0.5) * 8;
      const c = Math.random() > 0.6 ? cB : cA;
      colorArr[i * 3] = c.r; colorArr[i * 3 + 1] = c.g; colorArr[i * 3 + 2] = c.b;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colorArr, 3));
    const mat = new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.85 });
    const points = new THREE.Points(geo, mat);
    scene.add(points);

    let mouseX = 0, mouseY = 0;
    const handleMouse = (e: MouseEvent) => {
      const rect = mount.getBoundingClientRect();
      mouseX = (e.clientX - rect.left) / rect.width - 0.5;
      mouseY = (e.clientY - rect.top) / rect.height - 0.5;
    };
    mount.addEventListener("mousemove", handleMouse);

    let raf: number;
    const startTime = performance.now();
    const animate = () => {
      const t = (performance.now() - startTime) * 0.001;
      points.rotation.y = t * 0.025 + mouseX * 0.3;
      points.rotation.x = mouseY * 0.2;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    animate();

    const handleResize = () => {
      width = mount.clientWidth || width;
      height = mount.clientHeight || height;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", handleResize);
      mount.removeEventListener("mousemove", handleMouse);
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      geo.dispose();
      mat.dispose();
      renderer.dispose();
    };
  }, [count, colorA, colorB]);

  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

export function GlobeGraphic() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let width = mount.clientWidth || 280;
    let height = mount.clientHeight || 180;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 50);
    camera.position.z = 4.5;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const geo = new THREE.IcosahedronGeometry(1.6, 2);
    const mat = new THREE.MeshBasicMaterial({ color: "#F59E0B", wireframe: true, transparent: true, opacity: 0.55 });
    const globe = new THREE.Mesh(geo, mat);
    scene.add(globe);

    const coreGeo = new THREE.SphereGeometry(0.8, 16, 16);
    const coreMat = new THREE.MeshBasicMaterial({ color: "#06B6D4", wireframe: true, transparent: true, opacity: 0.45 });
    const core = new THREE.Mesh(coreGeo, coreMat);
    scene.add(core);

    let raf: number;
    const startTime = performance.now();
    const animate = () => {
      const t = (performance.now() - startTime) * 0.001;
      globe.rotation.y = t * 0.18;
      core.rotation.y = -t * 0.25;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      geo.dispose();
      mat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

export function TrophyGraphic() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let width = mount.clientWidth || 240;
    let height = mount.clientHeight || 160;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 50);
    camera.position.z = 4.2;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const torusGeo = new THREE.TorusGeometry(1.2, 0.22, 16, 32);
    const torusMat = new THREE.MeshBasicMaterial({ color: "#F59E0B", wireframe: true, transparent: true, opacity: 0.7 });
    const torus = new THREE.Mesh(torusGeo, torusMat);
    scene.add(torus);

    let raf: number;
    const startTime = performance.now();
    const animate = () => {
      const t = (performance.now() - startTime) * 0.001;
      torus.rotation.x = t * 0.3;
      torus.rotation.y = t * 0.4;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      torusGeo.dispose();
      torusMat.dispose();
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

export function VaultGraphic() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let width = mount.clientWidth || 240;
    let height = mount.clientHeight || 160;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 50);
    camera.position.z = 4.5;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const cubeGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    const cubeMat = new THREE.MeshBasicMaterial({ color: "#06B6D4", wireframe: true, transparent: true, opacity: 0.7 });
    const cube = new THREE.Mesh(cubeGeo, cubeMat);
    scene.add(cube);

    let raf: number;
    const startTime = performance.now();
    const animate = () => {
      const t = (performance.now() - startTime) * 0.001;
      cube.rotation.x = t * 0.25;
      cube.rotation.y = t * 0.35;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      cubeGeo.dispose();
      cubeMat.dispose();
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

