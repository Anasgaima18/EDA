import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Upload, FileUp, CheckCircle, AlertTriangle, X } from 'lucide-react';
import { toast } from 'sonner';

interface StageResumeModalProps {
  isOpen: boolean;
  projectId: string;
  workflowType: 'digital' | 'analog';
  onClose: () => void;
  onUploadSuccess: (updatedProject: any, stageNumber: number) => void;
}

export const StageResumeModal: React.FC<StageResumeModalProps> = ({
  isOpen,
  projectId,
  workflowType,
  onClose,
  onUploadSuccess
}) => {
  const [targetStage, setTargetStage] = useState<number>(workflowType === 'analog' ? 2 : 3);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setErrorMsg(null);
    }
  };

  const handleUploadAndResume = async () => {
    if (!selectedFile || !projectId) return;
    setUploading(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('target_stage', String(targetStage));

      const token = localStorage.getItem('scl_eda_access_token');
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data?.detail || 'Upload failed';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      toast.success(`Uploaded ${selectedFile.name} for Stage ${targetStage}`);
      setSelectedFile(null);
      onUploadSuccess(data, targetStage);
    } catch (err: any) {
      const msg = err?.message || 'Network error while uploading file';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const stageOptions =
    workflowType === 'digital'
      ? [
          { value: 2, label: 'Stage 2: Simulation (Provide Verilog .v / .sv)' },
          { value: 3, label: 'Stage 3: Design Synthesis (Provide Verilog .v / .sv)' },
          { value: 4, label: 'Stage 4: Placement & Routing (Provide Verilog .v)' },
          { value: 5, label: 'Stage 5: Physical Verification & DRC (Provide .def / .gds)' },
        ]
      : [
          { value: 2, label: 'Stage 2: Front-End Simulation (Provide SPICE .cir / .sp)' },
          { value: 3, label: 'Stage 3: Analog Layout (Provide SPICE .cir / .sp)' },
          { value: 4, label: 'Stage 4: Physical Verification DRC/LVS (Provide .gds)' },
        ];

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-800 bg-zinc-900 p-6 font-mono text-xs text-zinc-200 shadow-2xl space-y-4 focus:outline-none">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <Dialog.Title className="flex items-center space-x-2 text-blue-400 font-bold text-sm">
              <Upload className="w-4 h-4" />
              <span>Upload Design & Resume Stage</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="p-1 text-zinc-400 hover:text-white rounded cursor-pointer" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="text-zinc-400 leading-relaxed">
            Upload your existing Verilog (<code className="text-zinc-200">.v</code>), SPICE (<code className="text-zinc-200">.cir/.sp</code>), DEF (<code className="text-zinc-200">.def</code>), or GDSII (<code className="text-zinc-200">.gds</code>) file. It will be stored in your project workspace and wired into the SCL 1.2µm flow.
          </Dialog.Description>

          <div>
            <label htmlFor="resume-stage-select" className="block text-[11px] font-semibold text-zinc-300 uppercase mb-1">
              Target Stage:
            </label>
            <select
              id="resume-stage-select"
              value={targetStage}
              onChange={(e) => setTargetStage(Number(e.target.value))}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 text-xs text-blue-300 outline-none focus:border-blue-500"
            >
              {stageOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-[11px] font-semibold text-zinc-300 uppercase mb-1">
              Design File:
            </span>
            <div className="border-2 border-dashed border-zinc-700 hover:border-blue-500 rounded-lg p-5 text-center cursor-pointer bg-zinc-950/60 transition-colors">
              <input
                type="file"
                accept=".v,.sv,.cir,.sp,.def,.gds"
                onChange={handleFileChange}
                className="hidden"
                id="stage-file-input"
              />
              <label htmlFor="stage-file-input" className="cursor-pointer flex flex-col items-center">
                <FileUp className="w-8 h-8 text-blue-400 mb-2" />
                <span className="text-zinc-200 font-semibold">
                  {selectedFile ? selectedFile.name : 'Click to select .v, .sv, .cir, .sp, .def, or .gds'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-1">
                  {selectedFile
                    ? `${(selectedFile.size / 1024).toFixed(1)} KB ready to upload`
                    : 'Supported: IEEE Verilog, SPICE netlist, DEF, GDSII'}
                </span>
              </label>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-950/50 border border-red-800 rounded-lg text-red-300 flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {selectedFile && !errorMsg && (
            <div className="p-2.5 bg-emerald-950/30 border border-emerald-800/60 rounded-lg text-emerald-300 flex items-center space-x-2">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <span>Ready to upload <span className="font-semibold">{selectedFile.name}</span> to Stage {targetStage}.</span>
            </div>
          )}

          <div className="flex justify-end space-x-3 pt-3 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedFile || uploading}
              onClick={handleUploadAndResume}
              className={`px-4 py-2 rounded-lg font-bold transition-all ${
                !selectedFile || uploading
                  ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer'
              }`}
            >
              {uploading ? 'Uploading...' : `Upload & Jump to Stage ${targetStage}`}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
