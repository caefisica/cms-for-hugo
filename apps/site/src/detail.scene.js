export const size = [1440, 620];
export const phone = [390, 500];
export const ground = "#34171d";
export const look = "dots";
export const ink = "#f2dfbd";

const PAPER = "#e7d8b8";
const PAPER_DARK = "#b89b73";
const WOOD = "#5a2d27";
const BRASS = "#b88945";
const INKED = "#2a1718";
const SHADOW = "#1d1114";

function drawSheetFrame(context, wide, high) {
	context.fillStyle = PAPER;
	context.fillRect(0, 0, wide, high);
	context.strokeStyle = "rgba(42,23,24,.42)";
	context.lineWidth = 12;
	context.strokeRect(24, 24, wide - 48, high - 48);
}

function drawSheetText(context, title, lines, stamp, high) {
	context.fillStyle = INKED;
	context.font = "700 122px Georgia, serif";
	context.fillText(title, 74, 170);

	context.font = "500 64px Georgia, serif";
	lines.forEach((line, index) => context.fillText(line, 78, 310 + index * 92));

	context.fillStyle = "#7e342e";
	context.font = "700 54px Georgia, serif";
	context.fillText(stamp, 82, high - 92);
}

function drawSheetRules(context, wide, high) {
	for (let y = 560; y < high - 180; y += 42) {
		context.fillStyle = "rgba(42,23,24,.22)";
		context.fillRect(82, y, wide - 164, 4);
	}
}

function printMaterial(kit, title, lines, stamp) {
	return kit.printed((context, wide, high) => {
		drawSheetFrame(context, wide, high);
		drawSheetText(context, title, lines, stamp, high);
		drawSheetRules(context, wide, high);
	}, 800, 1000);
}

export function build({ THREE, scene, camera, kit, isPhone }) {
	camera.position.set(isPhone ? 3.0 : 3.3, isPhone ? 3.2 : 2.7, isPhone ? 8.2 : 6.6);
	camera.lookAt(3.0, 1.35, 0.2);
	kit.floor();

	const matte = (color, roughness = 0.72) => kit.matte(color, { roughness });
	const mesh = (geometry, material, at, turn = [0, 0, 0]) => {
		const part = new THREE.Mesh(geometry, material);
		part.position.set(...at);
		part.rotation.set(...turn);
		part.castShadow = true;
		part.receiveShadow = true;
		scene.add(part);
		return part;
	};
	const cylinder = (radius, length, color, at, turn = [0, 0, Math.PI / 2], segments = 32) =>
		mesh(new THREE.CylinderGeometry(radius, radius, length, segments), matte(color), at, turn);

	const table = kit.box([6.8, 0.28, 2.35], matte(WOOD), [2.15, 0.62, 0.15]);
	table.rotation.y = -0.08;
	kit.box([7.1, 0.16, 0.18], matte(BRASS), [2.1, 0.84, -1.02]);
	kit.box([7.1, 0.16, 0.18], matte(BRASS), [2.1, 0.84, 1.31]);
	for (const x of [-1.1, 5.2]) {
		for (const z of [-0.9, 1.15]) kit.box([0.28, 1.15, 0.28], matte(SHADOW), [x, 0.02, z]);
	}

	for (let index = 0; index < 21; index += 1) {
		const x = -0.8 + index * 0.29;
		cylinder(0.095, 2.18, index % 3 === 0 ? BRASS : PAPER_DARK, [x, 0.9, 0.15], [Math.PI / 2, 0, 0], 20);
	}

	cylinder(0.86, 1.65, PAPER_DARK, [-0.7, 2.0, -0.15], [0, 0, Math.PI / 2], 48);
	cylinder(0.9, 0.13, BRASS, [-1.58, 2.0, -0.15], [0, 0, Math.PI / 2], 48);
	cylinder(0.9, 0.13, BRASS, [0.18, 2.0, -0.15], [0, 0, Math.PI / 2], 48);
	for (let index = 0; index < 34; index += 1) {
		const angle = (index / 34) * Math.PI * 2;
		const y = 2.0 + Math.sin(angle) * 0.88;
		const z = -0.15 + Math.cos(angle) * 0.88;
		kit.box([1.42, 0.028, 0.055], matte(index % 2 ? BRASS : PAPER), [-0.7, y, z], [angle, 0, 0]);
	}
	kit.box([1.9, 0.18, 0.32], matte(SHADOW), [-0.7, 1.05, -0.15]);

	const random = kit.random(19);
	for (let index = 0; index < 42; index += 1) {
		const x = -1.25 + random() * 6.6;
		const z = -0.88 + random() * 2.0;
		const rivet = kit.ball(0.035 + random() * 0.018, matte(BRASS, 0.38), [x, 0.98 + random() * 0.07, z]);
		rivet.scale.y = 0.45;
	}

	const sheets = [
		{
			title: "index.md",
			lines: ["title: Imported post", "draft: false", "273 bytes"],
			stamp: "managed file",
			at: [3.1, 1.75, -0.28],
			turn: [-0.2, -0.36, 0.05],
		},
		{
			title: "guide.pdf",
			lines: ["page resource", "37 bytes", "sibling file"],
			stamp: "kept beside it",
			at: [4.35, 1.58, 0.45],
			turn: [-0.12, -0.58, -0.03],
		},
		{
			title: "manifest",
			lines: ["2 files", "310 bytes", "hash checked"],
			stamp: "outside edits stop",
			at: [2.55, 1.23, 1.03],
			turn: [-0.3, -0.18, 0.11],
		},
	];
	for (const sheet of sheets) {
		kit.box([1.55, 1.95, 0.045], printMaterial(kit, sheet.title, sheet.lines, sheet.stamp), sheet.at, sheet.turn);
	}

	kit.tube(
		[
			[0.05, 1.45, -0.12],
			[0.8, 1.45, -0.05],
			[1.55, 1.55, -0.08],
			[2.35, 1.73, -0.2],
		],
		0.055,
		matte(BRASS, 0.42),
	);
	kit.tube(
		[
			[1.55, 1.55, -0.08],
			[2.2, 1.25, 0.48],
			[2.75, 1.23, 0.85],
		],
		0.04,
		matte(BRASS, 0.42),
	);
	kit.tube(
		[
			[1.55, 1.55, -0.08],
			[2.65, 1.82, 0.18],
			[3.8, 1.7, 0.42],
		],
		0.04,
		matte(BRASS, 0.42),
	);

	for (let index = 0; index < 18; index += 1) {
		const x = 0.2 + index * 0.24;
		const dot = kit.ball(0.025, matte(PAPER), [x, 1.02, -0.95 + (index % 2) * 0.08]);
		dot.scale.y = 0.35;
	}
}
