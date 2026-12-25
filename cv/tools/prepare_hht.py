"""Prepare local CPU-compatible modules from pinned upstream HeadHunter sources."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1] / "outputs/ab"
OUT = ROOT / "hht_cpu"
OUT.mkdir(exist_ok=True)
for name, revision in [("HeadHunter", "b1c9e56e80a853c4e26c30622b45a6cd96d6e9a7"),
                       ("HHT", "5a781de24c6c09525b16cc73e343c08826195fec")]:
    assert subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT/name, text=True).strip() == revision
    subprocess.run(["git", "diff", "--exit-code", "HEAD"], cwd=ROOT/name, check=True)

net = (ROOT/"HeadHunter/head_detection/models/net.py").read_text()
net = net.replace("from head_detection.models.deformconv2d import DeformConv2d", "")
(OUT/"hh_net.py").write_text(net.replace(".cuda()", ""))
for module in ["im_utils", "particleFilter", "track", "tracker"]:
    source = (ROOT/"HHT"/(module+".py")).read_text()
    source = "\n".join(line for line in source.splitlines() if not line.startswith((
        "from scipy.misc", "from skimage", "import h5py", "import pycocotools",
        "import matplotlib", "from munkres", "munkres_inst =", "from tqdm")))
    source = source.replace("; import imageio", "").replace('torch.device("cuda")', 'torch.device("cpu")')
    source = source.replace("munkres_inst.compute(cost_matrix.tolist())",
                            "zip(*linear_sum_assignment(cost_matrix))")
    source = source.replace("np.squeeze(refined_det[:, 4:])", "refined_det[:, 4]")
    source = source.replace("np.array(refined_detection)", "np.array(refined_detection).reshape(-1, 5)")
    source = source.replace("if self.frame_number > 1:", "if self.cam_motion and self.frame_number > 1:")
    source = source.replace("lt.pos = self.align([lt.pos])[0]", "if self.cam_motion: lt.pos = self.align([lt.pos])[0]")
    (OUT/(module+".py")).write_text("from scipy.optimize import linear_sum_assignment\n"+source+"\n")
