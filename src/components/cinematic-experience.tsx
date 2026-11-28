"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, Circle, RotateCcw, Sparkles } from "lucide-react";
import styles from "./cinematic-experience.module.css";

type Direction = "slides" | "demo";

function LinkMark({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 56 48" fill="none" aria-hidden="true">
      <path d="M23 9.5h-3.5a9.6 9.6 0 0 0-6.8 2.8l-4.1 4.1a9.6 9.6 0 0 0 13.6 13.6l7-7" stroke="#7650EA" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M33 38.5h3.5a9.6 9.6 0 0 0 6.8-2.8l4.1-4.1a9.6 9.6 0 0 0-13.6-13.6l-7 7" stroke="#5F78F1" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ProjectPreview({ className = "" }: { className?: string }) {
  return (
    <div className={`${styles.productScreen} ${className}`} aria-label="SamePage project workspace preview">
      <div className={styles.productTopbar}>
        <div className={styles.productBrand}><LinkMark /><strong>SamePage</strong><span>/</span><span>Projects</span></div>
        <div className={styles.productBreadcrumb}>Illustrative example <span>/</span> Plastic waste presentation</div>
        <div className={styles.productMembers} aria-label="Two student teammates and Tina are shown"><i>1</i><i>2</i><i className={styles.tinaAvatar}><Sparkles size={12} /></i></div>
      </div>
      <div className={styles.productLayout}>
        <aside className={styles.productRail} aria-label="Workspace navigation">
          <span className={styles.railLabel}>WORKSPACE</span>
          <span className={styles.railItem}><span>⌂</span> Home</span>
          <span className={styles.railItem}><span>▤</span> Sessions</span>
          <span className={`${styles.railItem} ${styles.railActive}`}><span>▱</span> Projects</span>
          <div className={styles.railDivider} />
          <span className={styles.railLabel}>YOUR PROJECTS</span>
          <span className={styles.railProject}><i /> Plastic waste presentation</span>
          <div className={styles.railPrivacy}><span>Private by design</span><small>Plans stay yours until the team is ready.</small></div>
        </aside>
        <div className={styles.projectWorkspace}>
          <div className={styles.projectHeading}>
            <div><span className={styles.projectEyebrow}>ILLUSTRATIVE CLASS PROJECT</span><h3>Plastic waste presentation</h3><p>The students agree to give a five-minute presentation with two facts and one practical way to reduce single-use plastic.</p></div>
            <span className={styles.confirmedPill}><Check size={13} /> Sample choice</span>
          </div>
          <div className={styles.projectTabs}><span className={styles.selectedTab}>Overview</span><span>Tasks</span><span>Updates</span></div>
          <div className={styles.projectGrid}>
            <section className={styles.tasksPanel} aria-label="Confirmed tasks">
              <div className={styles.panelTitle}><div><strong>Example tasks</strong><small>Work the students can review</small></div><span>2 students</span></div>
              <div className={styles.projectTask}><span className={styles.taskBox}><Check size={13} /></span><div><strong>Find two facts about single-use plastic</strong><small>Use sources the class can check</small></div><span className={styles.ownerChip}><i>1</i> Student 1</span></div>
              <div className={styles.projectTask}><span className={styles.taskBox}><Circle size={12} /></span><div><strong>Choose one practical reusable alternative</strong><small>Explain how it can reduce plastic waste</small></div><span className={styles.ownerChip}><i>2</i> Student 2</span></div>
              <div className={styles.projectTask}><span className={styles.taskBox}><Circle size={12} /></span><div><strong>Put the facts and recommendation into five-minute slides</strong><small>Both students review the final presentation</small></div><span className={styles.ownerChip}><i>1</i> Student 1</span></div>
              <div className={styles.projectAddTask}>＋ <span>Add a task</span></div>
            </section>
            <aside className={styles.directionPanel}>
              <span className={styles.directionOverline}><span /> SAMPLE TEAM DIRECTION</span>
              <h4>Give one five-minute slide presentation.</h4>
              <p>Share two checkable facts and one practical way to reduce single-use plastic.</p>
              <div className={styles.directionDivider} />
              <span className={styles.directionMeta}>CONFIRMED BY</span>
              <div className={styles.confirmedBy}><span className={styles.confirmedAvatars}><i>1</i><i>2</i></span><span>Example team confirmation</span></div>
              <div className={styles.tinaReceipt}><Sparkles size={15} /><span><strong>Tina’s sample summary</strong><small>Owners review their tasks</small></span><Check size={14} /></div>
            </aside>
          </div>
          <div className={styles.projectProgress}><span>Project progress</span><div><i /></div><strong>1 of 3 tasks done</strong></div>
        </div>
      </div>
    </div>
  );
}

function SampleAssignment() {
  const [asked, setAsked] = useState(false);
  const [direction, setDirection] = useState<Direction | null>(null);

  useEffect(() => {
    const targetId = direction ? "sample-confirmation" : asked ? "clarification-title" : null;
    if (!targetId) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "center" }));
  }, [asked, direction]);

  const choose = (next: Direction) => {
    setDirection(next);
    setAsked(true);
  };

  return (
    <section className={styles.sample} id="sample" aria-labelledby="sample-title">
      <div className={styles.sampleHeader}>
        <div><p className={styles.sectionEyebrow}>SAMPLE CLASS ASSIGNMENT · TRY IT</p><h2 id="sample-title">One assignment.<br /><span>Two different plans.</span></h2></div>
        <p className={styles.sampleLead}>A teacher asks for a five-minute presentation about reducing plastic waste. One student plans research slides; another expects a live demonstration of a reusable alternative. If they divide the work too soon, each could prepare a different kind of presentation. See how SamePage helps them notice the mismatch, agree on what the class should see, and then split up the work.</p>
      </div>
      <div className={styles.assignment}>
        <span className={styles.assignmentLabel}>THE ASSIGNMENT · CLASS PRESENTATION</span>
        <p>“Give a five-minute presentation about reducing plastic waste.”</p>
        <p className={styles.assignmentExplanation}><strong>What’s unclear?</strong> The teacher has set the topic and time, but not whether the students should use slides or show something live. That missing detail is why they pictured different work.</p>
      </div>
      <div className={styles.interpretations} aria-label="Two teammates interpret the same assignment differently">
        <article className={styles.interpretation}>
          <div className={styles.personLine}><span className={`${styles.avatar} ${styles.avatarStudentOne}`}>1</span><div><strong>Student 1 <span>Plan A</span></strong><small>What this teammate thinks the assignment means</small></div></div>
          <p className={styles.interpretationText}>“I’ll make slides with research and explain the problem.”</p>
          <span className={styles.interpretationResult}>A short slide presentation</span>
        </article>
        <article className={styles.interpretation}>
          <div className={styles.personLine}><span className={`${styles.avatar} ${styles.avatarStudentTwo}`}>2</span><div><strong>Student 2 <span>Plan B</span></strong><small>What this teammate thinks the assignment means</small></div></div>
          <p className={styles.interpretationText}>“I thought we were bringing a reusable alternative and demonstrating it.”</p>
          <span className={styles.interpretationResult}>A live, hands-on demonstration</span>
        </article>
      </div>
      {!asked && <button className={styles.askButton} type="button" onClick={() => setAsked(true)}><Sparkles size={17} /> See Tina’s sample question</button>}
      {asked && !direction && <div className={styles.clarification} role="region" aria-live="polite" aria-labelledby="clarification-title">
        <div className={styles.tinaMark}><Sparkles size={20} /></div>
        <div className={styles.clarificationBody}>
          <p className={styles.sectionEyebrow}>SAMPLE · THE QUESTION TINA COULD ASK</p>
          <h3 id="clarification-title">Should the team make slides, or give a live demonstration?</h3>
          <p>One student is preparing research slides; the other expects to bring and demonstrate a reusable alternative. If they split up now, they may prepare two different presentations. First, the team needs to agree what the class should see.</p>
          <div className={styles.choices}>
            <button type="button" onClick={() => choose("slides")}>Give a five-minute slide presentation</button>
            <button type="button" onClick={() => choose("demo")}>Give a live demonstration of a reusable alternative</button>
          </div>
        </div>
      </div>}
      {direction && <div className={styles.verified} role="status" aria-live="polite">
        <div className={styles.verifiedHeader} id="sample-confirmation"><span className={styles.verifiedIcon}><Check size={17} /></span><div><p className={styles.sectionEyebrow}>ONE POSSIBLE TEAM AGREEMENT · SAMPLE</p><h3>{direction === "slides" ? "The team will give a five-minute slide presentation." : "The team will give a short live demonstration."}</h3></div></div>
        <p className={styles.verifiedSummary}>{direction === "slides" ? "For this example, the slides will include two checkable facts about single-use plastic and one practical reusable alternative." : "For this example, the students will show one reusable alternative, explain how it can replace single-use plastic, and keep the presentation to five minutes."}</p>
        <div className={styles.owners}><span><b>Student 1</b>{direction === "slides" ? " · finds two checkable facts" : " · explains the plastic-waste problem"}</span><span><b>Student 2</b>{direction === "slides" ? " · chooses a reusable alternative for the slides" : " · prepares and demonstrates a reusable alternative"}</span></div>
        <button className={styles.resetButton} type="button" onClick={() => { setDirection(null); setAsked(false); }}><RotateCcw size={13} /> Try another direction</button>
      </div>}
    </section>
  );
}

export function CinematicExperience() {
  const trackRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackMarkRef = useRef<HTMLDivElement>(null);
  const fallbackLeftRef = useRef<SVGGElement>(null);
  const fallbackRightRef = useRef<SVGGElement>(null);
  const openingRef = useRef<HTMLDivElement>(null);
  const conflictRef = useRef<HTMLDivElement>(null);
  const tinaRef = useRef<HTMLDivElement>(null);
  const resolutionRef = useRef<HTMLDivElement>(null);
  const productRef = useRef<HTMLDivElement>(null);
  const finalLineRef = useRef<HTMLDivElement>(null);
  const refreshTriggerRef = useRef<(() => void) | null>(null);
  const [webglReady, setWebglReady] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const skipToSample = (event: MouseEvent<HTMLAnchorElement>) => {
    const sample = document.getElementById("sample");
    if (!sample) return;
    event.preventDefault();
    window.history.pushState(null, "", "#sample");
    sample.scrollIntoView({ behavior: "instant", block: "start" });
    refreshTriggerRef.current?.();
    requestAnimationFrame(() => refreshTriggerRef.current?.());
  };

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!track || !stage || !canvas) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(motionQuery.matches);
    if (motionQuery.matches) return;

    let disposed = false;
    let renderer: import("three").WebGLRenderer | null = null;
    let scene: import("three").Scene | null = null;
    let camera: import("three").PerspectiveCamera | null = null;
    let linkLeft: import("three").Group | null = null;
    let linkRight: import("three").Group | null = null;
    let sculpture: import("three").Group | null = null;
    let pulse: import("three").Mesh | null = null;
    let pulseLight: import("three").PointLight | null = null;
    let shadowFloor: import("three").Mesh | null = null;
    let environmentTexture: import("three").Texture | null = null;
    let raf = 0;
    let visible = false;
    let firstFrameRendered = false;
    let contextLost = false;
    let observer: IntersectionObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let onContextLost: ((event: Event) => void) | null = null;
    let gsapContext: { revert: () => void } | null = null;
    const lookAt = { x: 0, y: 0, z: 0 };
    const coreMaterials: import("three").MeshPhysicalMaterial[] = [];

    const createLink = (THREE: typeof import("three"), points: number[][], color: string, metalColor: string) => {
      const group = new THREE.Group();
      const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(point[0], point[1], point[2])), false, "centripetal", 0.35);
      const coreMaterial = new THREE.MeshPhysicalMaterial({
        color: metalColor,
        metalness: 0.7,
        roughness: 0.16,
        clearcoat: 0.95,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.4,
        emissive: color,
        emissiveIntensity: 0.07,
      });
      coreMaterials.push(coreMaterial);
      const core = new THREE.Mesh(new THREE.TubeGeometry(curve, 180, 0.115, 20, false), coreMaterial);
      core.castShadow = true;
      core.receiveShadow = true;
      group.add(core);

      const glassMaterial = new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.04,
        roughness: 0.045,
        transmission: 0.72,
        thickness: 0.46,
        ior: 1.38,
        clearcoat: 1,
        clearcoatRoughness: 0.035,
        envMapIntensity: 1.8,
        specularIntensity: 1,
      });
      const glass = new THREE.Mesh(new THREE.TubeGeometry(curve, 180, 0.18, 24, false), glassMaterial);
      glass.castShadow = true;
      glass.receiveShadow = true;
      group.add(glass);

      for (const point of [points[0], points[points.length - 1]]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 16), glassMaterial);
        cap.position.set(point[0], point[1], point[2]);
        cap.castShadow = true;
        group.add(cap);
        const coreCap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 14), coreMaterial);
        coreCap.position.set(point[0], point[1], point[2]);
        coreCap.castShadow = true;
        group.add(coreCap);
      }
      return group;
    };

    const makeScene = async (THREE: typeof import("three")) => {
      try {
        const mobile = window.innerWidth <= 700;
        const compact = window.innerWidth <= 1000;
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !mobile, powerPreference: "low-power", stencil: false, depth: true });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.16;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.1 : 1.5));
        renderer.setClearColor(0xffffff, 0);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(mobile ? 35 : 31, 1, 0.1, 60);
        camera.position.set(0.1, 0.15, mobile ? 8.4 : 7.7);

        const [{ RoomEnvironment }] = await Promise.all([import("three/addons/environments/RoomEnvironment.js")]);
        if (disposed || !renderer) return;
        const pmrem = new THREE.PMREMGenerator(renderer);
        environmentTexture = pmrem.fromScene(new RoomEnvironment(), 0.045).texture;
        scene.environment = environmentTexture;
        pmrem.dispose();

        scene.add(new THREE.HemisphereLight(0xf8fbff, 0xc4cbe2, 2.1));
        const key = new THREE.DirectionalLight(0xffffff, 4.2);
        key.position.set(-3.2, 5.5, 5.2);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        key.shadow.camera.left = -5;
        key.shadow.camera.right = 5;
        key.shadow.camera.top = 5;
        key.shadow.camera.bottom = -5;
        key.shadow.bias = -0.0002;
        scene.add(key);
        const blueRim = new THREE.DirectionalLight(0xc7d8ff, 3.2);
        blueRim.position.set(4.7, 2.7, -3.8);
        scene.add(blueRim);
        const violetRim = new THREE.DirectionalLight(0xe1d5ff, 2.3);
        violetRim.position.set(-4.5, -1.5, -1.7);
        scene.add(violetRim);
        const fill = new THREE.PointLight(0xffffff, 28, 16, 2);
        fill.position.set(0, -3.5, 5);
        scene.add(fill);

        shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.ShadowMaterial({ color: 0x677094, opacity: 0.16 }));
        shadowFloor.rotation.x = -Math.PI / 2;
        shadowFloor.position.set(0, -1.08, 0);
        shadowFloor.receiveShadow = true;
        scene.add(shadowFloor);

        sculpture = new THREE.Group();
        linkLeft = createLink(THREE, [
          [0.12, 0.69, 0.11], [-0.28, 0.71, 0.12], [-0.73, 0.68, 0.1], [-1.02, 0.4, 0.02], [-1.08, 0.03, -0.05], [-0.91, -0.34, -0.01], [-0.57, -0.53, 0.07], [-0.18, -0.5, 0.15], [0.19, -0.18, 0.3],
        ], "#7650ea", "#403087");
        linkRight = createLink(THREE, [
          [-0.12, -0.69, -0.11], [0.28, -0.71, -0.12], [0.73, -0.68, -0.1], [1.02, -0.4, -0.02], [1.08, -0.03, 0.05], [0.91, 0.34, 0.01], [0.57, 0.53, -0.07], [0.18, 0.5, -0.15], [-0.19, 0.18, -0.3],
        ], "#5f78f1", "#31519b");
        sculpture.add(linkLeft, linkRight);
        sculpture.position.set(mobile ? 0 : compact ? 0 : 1.7, mobile ? (window.innerHeight <= 700 ? -1.7 : -1.42) : compact ? -1.2 : 0, 0);
        sculpture.scale.setScalar(mobile ? 0.9 : compact ? 0.82 : 1.08);
        scene.add(sculpture);

        pulse = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 16), new THREE.MeshBasicMaterial({ color: 0xc9b8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        pulse.position.set(0, 0, 0.48);
        sculpture.add(pulse);
        pulseLight = new THREE.PointLight(0x9b82ff, 0, 5, 2);
        pulseLight.position.copy(pulse.position);
        sculpture.add(pulseLight);
      } catch {
        setWebglReady(false);
        setWebglFallback(true);
      }
    };

    const createTimeline = async (ready: {
      THREE: typeof import("three");
      gsap: typeof import("gsap").gsap;
      ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger;
    }) => {
      if (disposed || !track || !stage) return;
      const { gsap, ScrollTrigger } = ready;
      gsap.registerPlugin(ScrollTrigger);
      refreshTriggerRef.current = () => ScrollTrigger.update();
      const nav = document.querySelector<HTMLElement>(".landing-nav");
      const mobile = window.matchMedia("(max-width: 700px)").matches;
      const compact = window.matchMedia("(max-width: 1000px)").matches;
      gsapContext = gsap.context(() => {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: track,
            pin: stage,
            pinSpacing: false,
            start: () => `top top+=${nav?.offsetHeight ?? 72}`,
            end: () => `+=${Math.max(1, track.offsetHeight - stage.offsetHeight)}`,
            scrub: 0.6,
            anticipatePin: 1,
            invalidateOnRefresh: true,
          },
        });

        tl.addLabel("hero", 0)
          .to(lookAt, { x: 0.3, y: 0.02, duration: 0.72, ease: "none" }, 0)
          .to(camera?.position ?? {}, { x: mobile ? 0.85 : 0.75, y: 0.42, z: mobile ? 8.15 : 7.25, duration: 0.72, ease: "none" }, 0)
          .to(sculpture?.rotation ?? {}, { y: 0.18, x: -0.06, z: 0.035, duration: 0.72, ease: "none" }, 0)
          .to(openingRef.current, { autoAlpha: 0, y: -12, duration: 0.18, ease: "none" }, 1.36)
          .addLabel("separate", 0.74)
          .to(lookAt, { x: 0.05, y: 0.08, duration: 0.82, ease: "none" }, 0.74)
          .to(camera?.position ?? {}, { x: mobile ? -0.5 : compact ? -0.15 : -1.45, y: mobile ? 0.58 : 0.8, z: mobile ? 8.2 : 7.05, duration: 0.82, ease: "none" }, 0.74)
          .to(sculpture?.position ?? {}, { x: mobile ? 0 : compact ? 0 : 0.15, y: mobile ? -1.58 : compact ? -0.45 : -0.82, duration: 0.82, ease: "none" }, 0.74)
          .to(sculpture?.scale ?? {}, { x: mobile ? 0.53 : compact ? 0.58 : 0.76, y: mobile ? 0.53 : compact ? 0.58 : 0.76, z: mobile ? 0.53 : compact ? 0.58 : 0.76, duration: 0.82, ease: "none" }, 0.74)
          .to(linkLeft?.position ?? {}, { x: mobile ? -0.56 : -0.7, y: 0.06, z: 0.18, duration: 0.8, ease: "none" }, 0.77)
          .to(linkRight?.position ?? {}, { x: mobile ? 0.56 : 0.7, y: -0.04, z: -0.18, duration: 0.8, ease: "none" }, 0.77)
          .to(linkLeft?.rotation ?? {}, { x: -0.16, y: -0.36, z: -0.12, duration: 0.8, ease: "none" }, 0.77)
          .to(linkRight?.rotation ?? {}, { x: 0.16, y: 0.36, z: 0.12, duration: 0.8, ease: "none" }, 0.77)
          .to(fallbackLeftRef.current, { x: mobile ? -25 : -48, y: -7, rotation: -9, duration: 0.8, ease: "none" }, 0.77)
          .to(fallbackRightRef.current, { x: mobile ? 25 : 48, y: 7, rotation: 9, duration: 0.8, ease: "none" }, 0.77)
          .to(fallbackMarkRef.current, { x: () => mobile || compact ? 0 : -window.innerWidth * 0.2, y: mobile ? 88 : compact ? 20 : 84, scale: mobile ? 0.66 : compact ? 0.58 : 0.78, duration: 0.8, ease: "none" }, 0.77)
          .fromTo(conflictRef.current, { autoAlpha: 0, y: 9 }, { autoAlpha: 1, y: 0, duration: 0.28, ease: "none" }, 1.58)
          .addLabel("clarify", 2.52)
          .to(conflictRef.current, { autoAlpha: 0, y: -8, duration: 0.22, ease: "none" }, 2.46)
          .to(camera?.position ?? {}, { x: mobile ? -0.5 : compact ? -0.15 : -0.05, duration: 0.34, ease: "none" }, 2.36)
          .fromTo(tinaRef.current, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.28, ease: "none" }, 2.68)
          .to(linkLeft?.position ?? {}, { x: mobile ? -0.26 : -0.36, y: 0.02, z: 0.12, duration: 0.9, ease: "none" }, 2.84)
          .to(linkRight?.position ?? {}, { x: mobile ? 0.26 : 0.36, y: -0.02, z: -0.12, duration: 0.9, ease: "none" }, 2.84)
          .to(sculpture?.position ?? {}, { x: mobile ? 0 : compact ? 0 : 2, y: mobile ? -1.58 : compact ? -0.45 : -0.02, duration: 0.34, ease: "none" }, 2.36)
          .to(sculpture?.scale ?? {}, { x: mobile ? 0.53 : compact ? 0.58 : 0.78, y: mobile ? 0.53 : compact ? 0.58 : 0.78, z: mobile ? 0.53 : compact ? 0.58 : 0.78, duration: 0.34, ease: "none" }, 2.36)
          .to(fallbackMarkRef.current, { x: () => mobile || compact ? 0 : window.innerWidth * 0.05, y: mobile ? 58 : compact ? 20 : 42, scale: mobile ? 0.53 : compact ? 0.58 : 0.76, duration: 0.34, ease: "none" }, 2.36)
          .to(pulse?.scale ?? {}, { x: 4.2, y: 4.2, z: 4.2, duration: 0.48, ease: "none" }, 2.94)
          .to((pulse?.material as import("three").MeshBasicMaterial | undefined) ?? {}, { opacity: 0.55, duration: 0.4, ease: "none" }, 2.94)
          .to(pulseLight ?? {}, { intensity: 7, duration: 0.38, ease: "none" }, 2.94)
          .to(coreMaterials, { emissiveIntensity: 0.34, duration: 0.34, ease: "none" }, 2.97)
          .to(coreMaterials, { emissiveIntensity: 0.08, duration: 0.58, ease: "none" }, 3.34)
          .to(pulseLight ?? {}, { intensity: 0, duration: 0.54, ease: "none" }, 3.34)
          .to((pulse?.material as import("three").MeshBasicMaterial | undefined) ?? {}, { opacity: 0, duration: 0.55, ease: "none" }, 3.34)
          .to(tinaRef.current, { autoAlpha: 0, y: -6, duration: 0.18, ease: "none" }, 3.37)
          .addLabel("reconnect", 3.52)
          .to(lookAt, { x: mobile ? 0 : compact ? 0.1 : 0.55, y: 0, duration: 1.0, ease: "none" }, 3.52)
          .to(camera?.position ?? {}, { x: mobile ? 0.05 : compact ? -0.05 : 0.2, y: 0.1, z: mobile ? 8 : 7.25, duration: 1.0, ease: "none" }, 3.52)
          .to(sculpture?.rotation ?? {}, { x: 0, y: 0, z: 0, duration: 0.88, ease: "none" }, 3.52)
          .to(linkLeft?.position ?? {}, { x: -0.12, y: 0, z: 0.05, duration: 0.85, ease: "none" }, 3.52)
          .to(linkRight?.position ?? {}, { x: 0.12, y: 0, z: -0.05, duration: 0.85, ease: "none" }, 3.52)
          .to(linkLeft?.rotation ?? {}, { x: 0, y: -0.035, z: 0, duration: 0.85, ease: "none" }, 3.52)
          .to(linkRight?.rotation ?? {}, { x: 0, y: 0.035, z: 0, duration: 0.85, ease: "none" }, 3.52)
          .to(fallbackLeftRef.current, { x: 0, y: 0, rotation: 0, duration: 0.8, ease: "none" }, 3.52)
          .to(fallbackRightRef.current, { x: 0, y: 0, rotation: 0, duration: 0.8, ease: "none" }, 3.52)
          .to(fallbackMarkRef.current, { x: () => mobile || compact ? 0 : window.innerWidth * 0.05, y: mobile ? 58 : compact ? 20 : 42, scale: mobile ? 0.53 : compact ? 0.58 : 0.76, duration: 0.8, ease: "none" }, 3.52)
          .fromTo(resolutionRef.current, { autoAlpha: 0, scale: 0.94 }, { autoAlpha: 1, scale: 1, duration: 0.34, ease: "none" }, 3.57)
          .to(resolutionRef.current, { autoAlpha: 0, scale: 1.02, duration: 0.18, ease: "none" }, 4.48)
          .addLabel("product", 4.66)
          .to(sculpture?.position ?? {}, { x: mobile ? -2.15 : compact ? -2.8 : -4.2, y: mobile ? 1.85 : compact ? 1.7 : 1.65, z: 1.2, duration: 0.78, ease: "none" }, 4.66)
          .to(sculpture?.scale ?? {}, { x: mobile ? 0.13 : 0.14, y: mobile ? 0.13 : 0.14, z: mobile ? 0.13 : 0.14, duration: 0.78, ease: "none" }, 4.66)
          .to(fallbackMarkRef.current, { x: () => mobile ? -window.innerWidth * 0.4 : compact ? -window.innerWidth * 0.41 : -window.innerWidth * 0.63, y: () => mobile ? -window.innerHeight * 0.57 : compact ? -window.innerHeight * 0.58 : -window.innerHeight * 0.34, scale: 0.14, duration: 0.78, ease: "none" }, 4.66)
          .to((shadowFloor?.material as import("three").ShadowMaterial | undefined) ?? {}, { opacity: 0, duration: 0.32, ease: "none" }, 4.66)
          .to(productRef.current, { autoAlpha: 1, scale: 1, y: 0, duration: 0.7, ease: "none" }, 4.66)
          .fromTo(finalLineRef.current, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.25, ease: "none" }, 5.1);

        ScrollTrigger.refresh();
      }, track);
    };

    const start = async () => {
      try {
        const [THREE, gsapModule, scrollModule] = await Promise.all([
          import("three"),
          import("gsap"),
          import("gsap/ScrollTrigger"),
        ]);
        if (disposed) return;
        await makeScene(THREE);
        if (disposed) return;
        await createTimeline({ THREE, gsap: gsapModule.gsap, ScrollTrigger: scrollModule.ScrollTrigger });

        const resize = () => {
          if (!renderer || !camera || !stage) return;
          const bounds = stage.getBoundingClientRect();
          renderer.setSize(Math.max(1, bounds.width), Math.max(1, bounds.height), false);
          camera.aspect = Math.max(1, bounds.width) / Math.max(1, bounds.height);
          camera.fov = window.innerWidth <= 700 ? 35 : 31;
          camera.updateProjectionMatrix();
          if (visible) render();
        };
        const render = () => {
          if (!renderer || !scene || !camera || contextLost || disposed || !visible) return;
          camera.lookAt(lookAt.x, lookAt.y, lookAt.z);
          renderer.render(scene, camera);
          if (!firstFrameRendered) {
            firstFrameRendered = true;
            setWebglReady(true);
          }
          raf = window.requestAnimationFrame(render);
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(stage);
        resize();
        observer = new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          if (visible && !raf) render();
          else if (!visible && raf) { cancelAnimationFrame(raf); raf = 0; }
        }, { threshold: 0.01 });
        observer.observe(track);
        onContextLost = (event: Event) => {
          event.preventDefault();
          contextLost = true;
          if (raf) cancelAnimationFrame(raf);
          setWebglReady(false);
          setWebglFallback(true);
        };
        canvas.addEventListener("webglcontextlost", onContextLost, false);
        if (visible) render();
      } catch {
        setWebglReady(false);
        setWebglFallback(true);
      }
    };

    void start();
    return () => {
      disposed = true;
      refreshTriggerRef.current = null;
      gsapContext?.revert();
      observer?.disconnect();
      resizeObserver?.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (onContextLost) canvas.removeEventListener("webglcontextlost", onContextLost);
      renderer?.dispose();
      environmentTexture?.dispose();
      scene?.traverse((object) => {
        const mesh = object as import("three").Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of materials) {
          const map = (material as import("three").Material & { map?: import("three").Texture }).map;
          map?.dispose();
          material.dispose();
        }
      });
    };
  }, []);

  return (
    <>
      <section className={`${styles.track} ${reducedMotion ? styles.reducedTrack : ""}`} ref={trackRef} aria-label="SamePage shows how a shared project becomes a shared plan">
        <div className={`${styles.stage} ${webglReady ? styles.webglReady : ""} ${webglFallback ? styles.webglFallback : ""}`} ref={stageRef}>
          <canvas className={styles.canvas} ref={canvasRef} aria-hidden="true" />
          <div className={styles.fallbackMark} ref={fallbackMarkRef} aria-hidden="true">
          <svg className={styles.fallbackSvg} viewBox="0 0 560 480" fill="none">
            <defs><linearGradient id="fallback-violet" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#a88cff"/><stop offset=".52" stopColor="#7454ed"/><stop offset="1" stopColor="#4c38b7"/></linearGradient><linearGradient id="fallback-blue" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#95b3ff"/><stop offset=".48" stopColor="#6687f5"/><stop offset="1" stopColor="#3754bd"/></linearGradient></defs>
            <g ref={fallbackLeftRef}><path d="M280 91h-42c-38 0-69 12-95 38l-38 38c-48 48-48 126 0 174 48 48 126 48 174 0l73-73" stroke="url(#fallback-violet)" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" /></g>
            <g ref={fallbackRightRef}><path d="M280 389h42c38 0 69-12 95-38l38-38c48-48 48-126 0-174-48-48-126-48-174 0l-73 73" stroke="url(#fallback-blue)" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" /></g>
          </svg>
          </div>

          <div className={styles.openingCopy} ref={openingRef}>
            <p className={styles.heroEyebrow}><span /> A CLASSROOM SCIENCE ASSIGNMENT · SAMPLE STORY</p>
            <h1>Same project.<br /><span>Different realities.</span></h1>
            <p className={styles.heroLead}>Two students get the same assignment: give a five-minute presentation about reducing plastic waste. One expects research slides; the other expects a live demonstration.</p>
            <a href="#sample" className={styles.skipLink} onClick={skipToSample}>Try the sample assignment</a>
            <p className={styles.scrollCue}>Scroll to see the difference take shape <span /></p>
          </div>

          <div className={styles.conflictCopy} ref={conflictRef}>
            <p className={styles.heroEyebrow}><span /> THE SHARED ASSIGNMENT · A FIVE-MINUTE PRESENTATION ABOUT REDUCING PLASTIC WASTE.</p>
            <div className={styles.conflictColumns}>
              <div><span>STUDENT 1 EXPECTS</span><strong>Research<br />slides</strong><p>“I’ll make slides with research and explain the problem.”</p></div>
              <i aria-hidden="true">≠</i>
              <div><span>STUDENT 2 EXPECTS</span><strong>Live<br />demonstration</strong><p>“I thought we were bringing a reusable alternative to show the class.”</p></div>
            </div>
            <p className={styles.conflictRisk}><strong>WHY IT MATTERS</strong>If they split the work now, they may prepare pieces for two different final projects.</p>
          </div>

          <div className={styles.tinaCopy} ref={tinaRef}>
            <div className={styles.tinaOrb}><Sparkles size={21} /></div>
            <p className={styles.heroEyebrow}>TINA · SAMEPAGE’S AI ASSISTANT</p>
            <h2>She points to the gap.<br />The students decide.</h2>
            <blockquote>“Should the team make research slides, or give a live demonstration of a reusable alternative?”</blockquote>
            <p className={styles.tinaFootnote}>Tina compares the students’ stated plans and asks one neutral question. She does not choose or approve the work.</p>
          </div>

          <div className={styles.resolutionCopy} ref={resolutionRef}>
            <p className={styles.heroEyebrow}><span /> THE STUDENTS CHOOSE THE SHARED PLAN</p>
            <h2>Different minds.<br /><span>One direction.</span></h2>
            <p>In this sample, they choose a five-minute slide presentation. One student finds two checkable facts; the other chooses a practical reusable alternative to recommend.</p>
          </div>

          <div className={styles.finalLine} ref={finalLineRef}><p>ONE SHARED PLAN. EVERYONE KNOWS THEIR NEXT STEP.</p></div>
          <div className={styles.productReveal} ref={productRef}><ProjectPreview /></div>
        </div>

        {reducedMotion && <div className={styles.staticStory}>
          <div className={styles.staticHero}><LinkMark /><p className={styles.sectionEyebrow}>ILLUSTRATIVE CLASS PRESENTATION</p><h2>Same project.<br /><span>Different realities.</span></h2><p>A teacher asks for a five-minute presentation about reducing plastic waste. One student expects research slides; the other expects a live demonstration of a reusable alternative.</p></div>
          <div className={styles.staticConflict}><p><strong>Student 1: research slides</strong><span>“I’ll make slides with research and explain the problem.”</span></p><b>ONE ASSIGNMENT<br />ONE QUESTION</b><p><strong>Student 2: live demonstration</strong><span>“I thought we were bringing a reusable alternative to show the class.” If they divide the work now, they may prepare two different presentations.</span></p></div>
          <div className={styles.staticTina}><p className={styles.sectionEyebrow}>TINA · SAMEPAGE’S AI ASSISTANT</p><h3>She points to the gap. The students decide.</h3><blockquote>“Should the team make research slides, or give a live demonstration of a reusable alternative?”</blockquote><p>Tina asks; the team chooses. In this sample, they choose five-minute slides with two checkable facts and one practical reusable alternative.</p></div>
          <p className={styles.staticConfirmation}>THE STUDENTS CONFIRM THE PLAN. TINA DOES NOT DECIDE.</p>
          <ProjectPreview className={styles.staticProduct} />
        </div>}
      </section>

      <section className={styles.tinaSection} aria-labelledby="tina-section-title">
        <div className={styles.tinaSectionCopy}><p className={styles.sectionEyebrow}>MEET TINA</p><h2 id="tina-section-title">A good assistant knows when to ask.</h2><p>Tina is SamePage’s AI assistant. During a team kickoff, she listens, reads back the plan, and asks about unclear responsibilities. Teammates correct her draft before anything becomes assigned work.</p><p className={styles.tinaPrivacy}>Her draft stays reviewable. Your team owns the decisions.</p></div>
        <div className={styles.conversation} aria-label="Example of Tina clarifying the team's plan">
          <div className={styles.conversationTop}><span className={styles.tinaMiniMark}><Sparkles size={16} /></span><span><strong>Tina</strong><small>SamePage AI assistant · example</small></span><span className={styles.conversationReady}>READY TO CLARIFY</span></div>
          <div className={styles.conversationMessage}><span>WHAT I HEARD · SAMPLE ASSIGNMENT</span><p>One student expects research slides. The other expects a live demonstration of a reusable alternative.</p></div>
          <div className={styles.conversationQuestion}><span>ONE THING TO CONFIRM</span><p>Should the team make research slides, or give a live demonstration of a reusable alternative?</p></div>
          <div className={styles.conversationReply}><span>ONE POSSIBLE TEAM ANSWER · SAMPLE</span><p>Give a five-minute slide presentation with two checkable facts and one practical reusable alternative.</p></div>
          <p className={styles.sampleDisclaimer}>This is a written illustration, not a live Tina response or a real team’s project.</p>
          <div className={styles.conversationFooter}><Check size={14} /><span>Ready for each owner to review</span></div>
        </div>
      </section>

      <section className={styles.workflowSection} aria-labelledby="workflow-title">
        <div className={styles.workflowIntro}><p className={styles.sectionEyebrow}>FROM CONVERSATION TO COORDINATION</p><h2 id="workflow-title">The plan keeps moving after the call.</h2><p>SamePage carries the team’s confirmed direction into one place where the work can progress.</p></div>
        <div className={styles.workflowSteps}>
          <article><span>Private plans</span><h3>Start with each person’s view</h3><p>Teammates describe what they understand and what they expect to do.</p></article>
          <article><span>Clarify together</span><h3>Tina asks about the gap</h3><p>She reads the plan back and gives the team a chance to correct it.</p></article>
          <article><span>Confirm the record</span><h3>Owners check their tasks</h3><p>Each person reviews what they own and the boundaries around it.</p></article>
          <article><span>Keep the project current</span><h3>Updates stay with the work</h3><p>Progress and open questions remain visible in the shared project.</p></article>
        </div>
      </section>

      <SampleAssignment />

      <section className={styles.useCases} aria-labelledby="use-cases-title">
        <div><p className={styles.sectionEyebrow}>WHERE CLARITY MATTERS</p><h2 id="use-cases-title">Different work.<br />Same need to agree.</h2></div>
        <div className={styles.useCaseList}>
          <article><h3>Education</h3><p>For example, agree whether a five-minute class presentation should use research slides or include a live demonstration before students divide the work.</p></article>
          <article><h3>Scientific research</h3><p>Compare how researchers plan to handle samples, run a protocol, or record a result so method differences surface early.</p></article>
          <article><h3>Community projects</h3><p>Make volunteer roles, event setup, and handoffs clear before people arrive to help.</p></article>
        </div>
      </section>

      <section className={styles.closing} aria-labelledby="closing-title">
        <div className={styles.closingMark}><LinkMark /></div>
        <p className={styles.sectionEyebrow}>GET THE TEAM ON THE SAME PAGE</p>
        <h2 id="closing-title">Start with a conversation.<br /><span>Leave with clear work.</span></h2>
        <p>Invite your team, bring Tina into the kickoff, and make the plan reviewable by everyone who owns a part of it.</p>
        <a className={styles.closingLink} href="/auth?mode=signup">Create your account</a>
      </section>
    </>
  );
}
