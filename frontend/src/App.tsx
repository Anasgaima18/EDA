import React, { useState, useEffect } from 'react';
import { 
  Cpu, 
  Terminal, 
  FileCode, 
  Play, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Download, 
  Activity, 
  Settings2,
  Box,
  Layers,
  ChevronRight,
  ChevronLeft,
  Copy,
  Check,
  ShieldAlert,
  Sparkles,
  RefreshCw,
  FolderDown,
  Code2,
  FileText,
  Package,
  Lock,
  Save
} from 'lucide-react';
import { toast } from 'sonner';
import { InteractiveWaveformViewer } from './components/InteractiveWaveformViewer';
import { InteractiveGDSViewer } from './components/InteractiveGDSViewer';
import { InteractiveTimingCycleViewer } from './components/InteractiveTimingCycleViewer';
import { AnalogStageView } from './components/AnalogStageView';
import { StageResumeModal } from './components/StageResumeModal';
import { WatermelonChatInput } from './components/ui/WatermelonChatInput';
import { ReasoningTrace, ThinkingStep } from './components/ui/ReasoningTrace';

interface Stage {
  stage_number: number;
  name: string;
  tools: string[];
  description: string;
  input_artifacts: string[];
  output_artifacts: string[];
  tool_status: string;
}

interface Run {
  id: string;
  stage_number: number;
  stage_name: string;
  tool_name: string;
  tool_version: string;
  status: string;
  exit_code: number;
  stdout: string;
  stderr: string;
  execution_time_ms: number;
  validation: string;
  created_at: string;
}

interface Artifact {
  id: string;
  stage_number: number;
  name: string;
  artifact_type: string;
  path: string;
  size_bytes: number;
  sha256: string;
}

interface Message {
  id: string;
  sender: 'user' | 'assistant';
  content: string;
  stage_context: number;
  created_at: string;
}

interface ProjectData {
  id: string;
  name: string;
  description: string;
  workflow_type: 'analog' | 'digital';
  current_stage: number;
  specification: Record<string, any>;
  specification_revision: number;
  stages: Stage[];
  messages: Message[];
  runs: Run[];
  artifacts: Artifact[];
  tool_inventory: Record<string, any>;
}

export default function App() {
  const [project, setProject] = useState<ProjectData | null>(null);
  const [selectedStage, setSelectedStage] = useState<number>(1);
  const [inputMsg, setInputMsg] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [executing, setExecuting] = useState<boolean>(false);
  const [runningAll, setRunningAll] = useState<boolean>(false);
  const [stageTab, setStageTab] = useState<'output' | 'secondary' | 'logs' | 'artifacts'>('output');
  const [vcdData, setVcdData] = useState<string>('');
  const [vcdLoading, setVcdLoading] = useState<boolean>(false);
  const [defData, setDefData] = useState<string>('');
  const [defLoading, setDefLoading] = useState<boolean>(false);
  const [synthNetlist, setSynthNetlist] = useState<string>('');
  const [lecReport, setLecReport] = useState<string>('');
  const [drcReport, setDrcReport] = useState<string>('');
  const [timingReport, setTimingReport] = useState<string>('');
  const [copilotOpen, setCopilotOpen] = useState<boolean>(false);
  const [resumeModalOpen, setResumeModalOpen] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [thinkingSteps, setThinkingSteps] = useState<ThinkingStep[]>([]);
  const [thinkingText, setThinkingText] = useState<string>('');
  const [thinkingElapsed, setThinkingElapsed] = useState<number>(0);
  const [rtlDraft, setRtlDraft] = useState<string>('');
  const [rtlDirty, setRtlDirty] = useState<boolean>(false);
  const [savingRtl, setSavingRtl] = useState<boolean>(false);
  const [stageSteps, setStageSteps] = useState<ThinkingStep[]>([]);
  const [stageLiveLog, setStageLiveLog] = useState<string>('');
  const [stageElapsed, setStageElapsed] = useState<number>(0);

  useEffect(() => {
    initProject();
  }, []);

  useEffect(() => {
    if (!project) return;
    const nextCode =
      project.workflow_type === 'analog'
        ? project.specification?.custom_spice || ''
        : project.specification?.custom_verilog || '';
    setRtlDraft(nextCode);
    setRtlDirty(false);
  }, [project?.id, project?.specification?.custom_verilog, project?.specification?.custom_spice, project?.workflow_type]);

  const getAuthHeaders = (jsonBody = true): Record<string, string> => {
    const token = localStorage.getItem('scl_eda_access_token');
    return {
      ...(jsonBody ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const initProject = async () => {
    setLoading(true);
    try {
      const searchQuery = window.location.search || (window.location.hash.includes('?') ? '?' + window.location.hash.split('?')[1] : '');
      const params = new URLSearchParams(searchQuery);
      const urlProjectId = params.get('projectId');
      let data: any = null;
      if (urlProjectId) {
        const existingRes = await fetch(`/api/projects/${encodeURIComponent(urlProjectId)}`, {
          headers: getAuthHeaders(false),
        });
        if (existingRes.ok) {
          data = await existingRes.json();
        }
      }
      if (!data) {
        const lastProjectId = localStorage.getItem('scl_eda_last_project_id');
        if (lastProjectId) {
          const lastRes = await fetch(`/api/projects/${encodeURIComponent(lastProjectId)}`, {
            headers: getAuthHeaders(false),
          });
          if (lastRes.ok) {
            data = await lastRes.json();
          }
        }
      }
      if (!data) {
        const listRes = await fetch('/api/projects', { headers: getAuthHeaders(false) });
        if (listRes.ok) {
          const listJson = await listRes.json();
          const recent = (listJson.projects || [])[0];
          if (recent?.id) {
            const recentRes = await fetch(`/api/projects/${encodeURIComponent(recent.id)}`, {
              headers: getAuthHeaders(false),
            });
            if (recentRes.ok) {
              data = await recentRes.json();
            }
          }
        }
      }
      if (!data) {
        const res = await fetch('/api/projects', {
          method: 'POST',
          headers: getAuthHeaders(true),
          body: JSON.stringify({
            name: 'Untitled ASIC Design',
            description: 'SCL 1.2µm Custom Hardware Design',
            workflow_type: 'digital'
          })
        });
        data = await res.json();
      }
      if (!data) return;
      if (data.id) {
        localStorage.setItem('scl_eda_last_project_id', data.id);
      }
      setProject(data);
      setSelectedStage(data.current_stage || 1);
      const arts: Artifact[] = data.artifacts || [];
      const vcdArt = [...arts].reverse().find((a) => a.name.endsWith('.vcd'));
      if (vcdArt) {
        loadVcdData(vcdArt.path);
      }
      const defArt = [...arts].reverse().find((a) => a.name.endsWith('.def'));
      if (defArt) {
        loadDefData(defArt.path);
      }
    } catch (e) {
      console.error('Failed to init project', e);
    } finally {
      setLoading(false);
    }
  };

  const loadVcdData = async (filePath: string) => {
    setVcdLoading(true);
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) {
        const text = await res.text();
        setVcdData(text);
      }
    } catch (e) {
      console.error('Failed to load VCD', e);
    } finally {
      setVcdLoading(false);
    }
  };

  const loadDefData = async (filePath: string) => {
    setDefLoading(true);
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) {
        const text = await res.text();
        setDefData(text);
      }
    } catch (e) {
      console.error('Failed to load DEF', e);
    } finally {
      setDefLoading(false);
    }
  };

  const loadSynthNetlist = async (filePath: string) => {
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) setSynthNetlist(await res.text());
    } catch (e) {
      console.error('Failed to load netlist', e);
    }
  };

  const loadLecReport = async (filePath: string) => {
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) setLecReport(await res.text());
    } catch (e) {
      console.error('Failed to load LEC report', e);
    }
  };

  const loadDrcReport = async (filePath: string) => {
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) setDrcReport(await res.text());
    } catch (e) {
      console.error('Failed to load DRC report', e);
    }
  };

  const loadTimingReport = async (filePath: string) => {
    try {
      const res = await fetch(`/api/artifacts/download?path=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) setTimingReport(await res.text());
    } catch (e) {
      console.error('Failed to load timing report', e);
    }
  };

  const downloadBlobUrl = async (url: string, fallbackName: string) => {
    try {
      const res = await fetch(url, { headers: getAuthHeaders(false) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err?.detail || `Download failed (${res.status})`);
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      toast.success(`Downloaded ${fallbackName}`);
    } catch (e) {
      toast.error('Failed to download file');
    }
  };

  const getStagePrerequisiteError = (stageNum: number): string | null => {
    if (!project || stageNum === 1) return null;
    const passed = new Set(project.runs.filter(r => r.status === 'passed').map(r => r.stage_number));
    const artNames = new Set(project.artifacts.map(a => a.name));
    if (project.workflow_type === 'digital') {
      const hasRtl = passed.has(1) || Boolean(project.specification?.custom_verilog);
      const hasSynth = passed.has(3) || project.artifacts.some(a => a.name.endsWith('_synth_scl120.v'));
      const hasDef = passed.has(4) || artNames.has('layout.def');
      if ((stageNum === 2 || stageNum === 3) && !hasRtl) {
        return 'Run Stage 1 (RTL Coding) or upload a Verilog (.v) file first.';
      }
      if (stageNum === 4 && !hasSynth) {
        return 'Run Stage 3 (Design Synthesis) first to generate the gate netlist.';
      }
      if (stageNum === 6 && !hasSynth) {
        return 'Run Stage 3 (Design Synthesis) first for OpenSTA.';
      }
      if ((stageNum === 5 || stageNum === 7) && !hasDef) {
        return 'Run Stage 4 (Placement and Routing) or upload a DEF layout first.';
      }
    } else {
      const hasSpice = passed.has(1) || Boolean(project.specification?.custom_spice);
      const hasLayout = passed.has(3) || artNames.has('analog_layout.gds');
      const hasPex = passed.has(5) || artNames.has('extracted_pex.cir');
      if ((stageNum === 2 || stageNum === 3) && !hasSpice) {
        return 'Run Stage 1 or upload a SPICE (.cir/.sp) file first.';
      }
      if ((stageNum === 4 || stageNum === 5 || stageNum === 7) && !hasLayout) {
        return 'Run Stage 3 (Analog Layout) or upload a GDSII file first.';
      }
      if (stageNum === 6 && !hasPex) {
        return 'Run Stage 5 (Parasitic Extraction) first.';
      }
    }
    return null;
  };

  const findLatestArtifact = (artifacts: Artifact[] | undefined, pred: (a: Artifact) => boolean) =>
    artifacts ? [...artifacts].reverse().find(pred) : undefined;

  const handleSelectStage = (stageNum: number) => {
    setSelectedStage(stageNum);
    setStageTab('output');
    if (!executing) {
      setStageSteps([]);
      setStageLiveLog('');
    }

    if (stageNum === 2 && project?.artifacts) {
      const vcdArt = findLatestArtifact(project.artifacts, a => a.name.endsWith('.vcd'));
      if (vcdArt) loadVcdData(vcdArt.path);
    }
    if (stageNum === 3 && project?.artifacts) {
      const netArt = findLatestArtifact(project.artifacts, a => a.stage_number === 3 && a.name.endsWith('.v'));
      if (netArt) loadSynthNetlist(netArt.path);
      const lecArt = findLatestArtifact(project.artifacts, a => a.name.includes('lec'));
      if (lecArt) loadLecReport(lecArt.path);
    }
    if ((stageNum === 4 || stageNum === 5 || stageNum === 7) && project?.artifacts) {
      const defArt = findLatestArtifact(project.artifacts, a => a.name.endsWith('.def'));
      if (defArt) loadDefData(defArt.path);
    }
    if (stageNum === 5 && project?.artifacts) {
      const drcArt = findLatestArtifact(project.artifacts, a => a.name.includes('drc'));
      if (drcArt) loadDrcReport(drcArt.path);
    }
    if (stageNum === 6 && project?.artifacts) {
      const staArt = findLatestArtifact(project.artifacts, a => a.name.includes('timing_report'));
      if (staArt) loadTimingReport(staArt.path);
    }
  };

  const consumeStageSseStream = async (url: string, payload: Record<string, any>): Promise<ProjectData | null> => {
    setStageSteps([]);
    setStageLiveLog('');
    const t0 = performance.now();
    let finalProject: ProjectData | null = null;

    const res = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.detail || `Request failed (${res.status})`);
    }
    if (!res.body) throw new Error('No response stream');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        const dataLine = block.split('\n').find(l => l.startsWith('data:'));
        if (!dataLine) continue;
        try {
          const ev = JSON.parse(dataLine.slice(5).trim());
          if (ev.type === 'step') {
            setStageSteps(prev => {
              const idx = prev.findIndex(s => s.id === ev.id);
              const nextStep: ThinkingStep = { id: ev.id, status: ev.status, title: ev.title };
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = nextStep;
                return copy;
              }
              return [...prev, nextStep];
            });
          } else if (ev.type === 'log' && ev.delta) {
            setStageLiveLog(prev => (prev + ev.delta).slice(-32000));
          } else if (ev.type === 'done' && ev.project) {
            finalProject = ev.project;
          } else if (ev.type === 'error') {
            throw new Error(ev.message || 'Stage execution failed');
          }
        } catch (parseErr: any) {
          if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
    }

    setStageElapsed((performance.now() - t0) / 1000);
    return finalProject;
  };

  const handleFixSim = async () => {
    if (!project || executing || runningAll) return;
    setExecuting(true);
    try {
      const data = await consumeStageSseStream(`/api/projects/${project.id}/fix-sim/stream`, {});
      if (!data) return;
      setProject(data);
      const latestRun = data.runs?.find((r: Run) => r.stage_number === 2);
      if (latestRun?.status === 'passed') {
        toast.success('Simulation Auto-Fix complete: Stage 2 passed!');
        const vcdArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.stage_number === 2 && a.name.endsWith('.vcd'));
        if (vcdArt) await loadVcdData(vcdArt.path);
      } else {
        toast.error('Stage 2 simulation still failing — check Execution Console');
      }
    } catch (e: any) {
      toast.error(e.message || 'Simulation Auto-Fix failed');
    } finally {
      setExecuting(false);
    }
  };

  const handleFixDrc = async () => {
    if (!project || executing || runningAll) return;
    setExecuting(true);
    try {
      const data = await consumeStageSseStream(`/api/projects/${project.id}/fix-drc/stream`, {});
      if (!data) return;
      setProject(data);
      const latestRun = data.runs?.find((r: Run) => r.stage_number === 5);
      const valObj: any = typeof latestRun?.validation === 'string' ? JSON.parse(latestRun.validation) : latestRun?.validation;
      const afterCount = valObj?.drc_violations;
      if (afterCount === 0) {
        toast.success('DRC Auto-Fix complete: 0 violations!');
      } else {
        toast.success(`DRC Auto-Fix complete: ${afterCount ?? '?'} violations remaining`);
      }
    } catch (e: any) {
      toast.error(e.message || 'DRC Auto-Fix failed');
    } finally {
      setExecuting(false);
    }
  };

  const runStage = async (stageNum: number) => {
    if (!project || executing || runningAll) return;
    const prereqErr = getStagePrerequisiteError(stageNum);
    if (prereqErr) {
      toast.error(prereqErr);
      return;
    }
    setExecuting(true);
    try {
      const data = await consumeStageSseStream('/api/projects/execute-stage/stream', {
        project_id: project.id,
        stage_number: stageNum,
      });
      if (!data) return;
      setProject(data);
      const latestRun = data.runs?.find((r: Run) => r.stage_number === stageNum);
      if (latestRun?.status === 'passed') {
        toast.success(`Stage ${stageNum} passed`);
      } else if (latestRun?.status === 'failed') {
        toast.error(`Stage ${stageNum} failed — check Execution Console`);
      } else if (latestRun?.status === 'blocked') {
        toast.warning(`Stage ${stageNum} blocked — check Execution Console`);
      }

      if (stageNum === 2) {
        const vcdArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.stage_number === 2 && a.name.endsWith('.vcd'));
        if (vcdArt) {
          await loadVcdData(vcdArt.path);
        }
      } else if (stageNum === 3) {
        const netArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.stage_number === 3 && a.name.endsWith('.v'));
        if (netArt) await loadSynthNetlist(netArt.path);
        const lecArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.includes('lec'));
        if (lecArt) await loadLecReport(lecArt.path);
      } else if (stageNum === 4) {
        const defArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.endsWith('.def'));
        if (defArt) {
          await loadDefData(defArt.path);
        }
      } else if (stageNum === 5) {
        const drcArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.includes('drc'));
        if (drcArt) await loadDrcReport(drcArt.path);
      } else if (stageNum === 6) {
        const staArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.includes('timing_report'));
        if (staArt) await loadTimingReport(staArt.path);
      }
      handleSelectStage(stageNum);
    } catch (e: any) {
      console.error('Execution error', e);
      toast.error(e?.message || 'Stage execution request failed');
      setStageSteps(prev => prev.map(s => (s.status === 'running' ? { ...s, status: 'failed' } : s)));
    } finally {
      setExecuting(false);
    }
  };

  const runAllStages = async () => {
    if (!project || executing || runningAll) return;
    setRunningAll(true);
    setExecuting(true);
    try {
      const data = await consumeStageSseStream('/api/projects/run-all-stages/stream', {
        project_id: project.id,
      });
      if (!data) return;
      setProject(data);
      handleSelectStage(data.current_stage || 7);
      const vcdArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.endsWith('.vcd'));
      if (vcdArt) await loadVcdData(vcdArt.path);
      const defArt = findLatestArtifact(data.artifacts, (a: Artifact) => a.name.endsWith('.def'));
      if (defArt) {
        await loadDefData(defArt.path);
      }
      toast.success('Full 7-stage RTL-to-GDSII flow finished');
    } catch (e: any) {
      console.error('Failed to run all stages', e);
      toast.error(e?.message || 'Failed to run full flow');
      setStageSteps(prev => prev.map(s => (s.status === 'running' ? { ...s, status: 'failed' } : s)));
    } finally {
      setExecuting(false);
      setRunningAll(false);
    }
  };

  const streamAiEndpoint = async (
    url: string,
    payload: Record<string, any>,
    stayOnStage = false
  ) => {
    if (!project || isThinking) return;
    setCopilotOpen(true);
    setIsThinking(true);
    setThinkingSteps([]);
    setThinkingText('');
    const t0 = performance.now();

    let completed = false;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.detail || `AI stream failed (${res.status})`);
      }
      if (!res.body) throw new Error('No response stream');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const block of lines) {
          const dataLine = block.split('\n').find(l => l.startsWith('data:'));
          if (!dataLine) continue;
          try {
            const ev = JSON.parse(dataLine.slice(5).trim());
            if (ev.type === 'step') {
              setThinkingSteps(prev => {
                const idx = prev.findIndex(s => s.id === ev.id);
                const nextStep: ThinkingStep = { id: ev.id, status: ev.status, title: ev.title };
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = nextStep;
                  return copy;
                }
                return [...prev, nextStep];
              });
            } else if (ev.type === 'thinking' && ev.delta) {
              setThinkingText(prev => prev + ev.delta);
            } else if (ev.type === 'done' && ev.project) {
              completed = true;
              setProject(ev.project);
              if (!stayOnStage) {
                handleSelectStage(1);
              }
            } else if (ev.type === 'error') {
              completed = true;
              setThinkingText(prev => prev + `\n[Error] ${ev.message}`);
              toast.error(ev.message || 'AI request failed');
            }
          } catch {
            // ignore malformed chunk
          }
        }
      }
      if (!completed) {
        setThinkingText(prev => prev + '\n[Stream interrupted — connection closed before completion. Please retry.]');
        toast.error('AI stream interrupted before completion. Please retry.');
      }
    } catch (e: any) {
      console.error('AI stream error', e);
      const msg = e?.message || 'Failed to reach AI server';
      setThinkingText(prev => prev + `\n[Error] ${msg}`);
      toast.error(msg);
    } finally {
      setThinkingSteps(prev => prev.map(s => (s.status === 'running' ? { ...s, status: 'failed' } : s)));
      setThinkingElapsed((performance.now() - t0) / 1000);
      setIsThinking(false);
    }
  };

  const askStageAI = async (customMessage?: string, mode: 'explain' | 'fix' = 'explain') => {
    if (!project || isThinking) return;
    const defaultMsg =
      mode === 'fix'
        ? `Diagnose Stage ${selectedStage} (${currentStageObj.name}) errors or warnings from the tool logs and explain/fix the root cause.`
        : `Explain Stage ${selectedStage} (${currentStageObj.name}) inputs, metrics, and outputs clearly for me.`;
    await streamAiEndpoint(
      '/api/projects/assist/stream',
      {
        project_id: project.id,
        stage_number: selectedStage,
        message: (customMessage || defaultMsg).trim(),
        mode,
      },
      true
    );
  };

  const sendHardwarePrompt = async (promptText: string) => {
    if (!project || !promptText.trim() || isThinking) return;
    const trimmed = promptText.trim();
    setInputMsg('');

    // If user is on Stage 2+ or asking a question/explain/debug, route to Stage-Aware AI Assistant
    const isAssistQuestion =
      selectedStage >= 2 ||
      /^(explain|why|what|how|help|debug|diagnose|fix|analyze|check|summarize)\b/i.test(trimmed);

    if (isAssistQuestion) {
      const mode: 'explain' | 'fix' = /\b(fix|repair|patch|resolve|error|fail)\b/i.test(trimmed) ? 'fix' : 'explain';
      await askStageAI(trimmed, mode);
      return;
    }

    await streamAiEndpoint(
      '/api/projects/chat/stream',
      { project_id: project.id, message: trimmed },
      false
    );
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const saveSourceCode = async () => {
    if (!project || !rtlDraft.trim() || savingRtl) return;
    setSavingRtl(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/source`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ source_code: rtlDraft }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.detail || 'Failed to save source code');
        return;
      }
      setProject(data);
      setRtlDirty(false);
      toast.success(
        project.workflow_type === 'analog'
          ? 'Saved SPICE netlist to project specification'
          : `Saved Verilog RTL (${data.specification?.custom_top_module || 'design'})`
      );
    } catch {
      toast.error('Network error saving source code');
    } finally {
      setSavingRtl(false);
    }
  };

  if (loading || !project) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-zinc-950 text-zinc-300 font-mono text-xs">
        <Activity className="w-4 h-4 animate-spin mr-2 text-blue-500" /> Initializing SCL 1.2µm Semiconductor Platform...
      </div>
    );
  }

  const parseValidation = (run?: Run): Record<string, any> => {
    if (!run?.validation) return {};
    if (typeof run.validation === 'object') return run.validation as Record<string, any>;
    try {
      return JSON.parse(run.validation);
    } catch {
      return {};
    }
  };

  const currentStageObj = project.stages.find(s => s.stage_number === selectedStage) || project.stages[0];
  const stageRun = project.runs.find(r => r.stage_number === selectedStage);
  const stageVal = parseValidation(stageRun);
  const stageArtifacts = project.artifacts.filter(a => a.stage_number === selectedStage);
  const topModuleName =
    project.workflow_type === 'analog'
      ? 'analog_tapeout'
      : project.specification?.custom_top_module || 'design_top';

  const stageComponentsSummary = (() => {
    const items: string[] = [];
    if (project.workflow_type === 'digital') {
      const vSrc = String(project.specification?.custom_verilog || '');
      if (vSrc) {
        const portM = vSrc.match(/\bmodule\s+[A-Za-z_][A-Za-z0-9_]*\s*(?:#\s*\([^)]*\))?\s*\(([\s\S]*?)\)\s*;/);
        if (portM) {
          const portNames = portM[1]
            .replace(/\/\/.*$/gm, '')
            .split(',')
            .map((p) => p.trim().split(/\s+/).pop() || '')
            .filter((n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n));
          if (portNames.length > 0) {
            items.push(`Ports (${portNames.length}): ${portNames.join(', ')}`);
          }
        }
      }
      const s3Run = project.runs.find((r) => r.stage_number === 3 && r.status === 'passed');
      const s3Val = parseValidation(s3Run);
      const breakdown = (s3Val.mapped_cell_breakdown || {}) as Record<string, number>;
      const cellEntries = Object.entries(breakdown);
      if (cellEntries.length > 0) {
        items.push(`SCL Cells: ${cellEntries.map(([k, v]) => `${k}×${v}`).join(', ')}`);
      }
    } else {
      const spSrc = String(project.specification?.custom_spice || '');
      if (spSrc) {
        const lines = spSrc.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('*') && !l.startsWith('.'));
        const nmos = lines.filter((l) => /^m/i.test(l) && /nmos/i.test(l)).length;
        const pmos = lines.filter((l) => /^m/i.test(l) && /pmos/i.test(l)).length;
        const res = lines.filter((l) => /^r/i.test(l)).length;
        const cap = lines.filter((l) => /^c/i.test(l)).length;
        const vsrc = lines.filter((l) => /^[vi]/i.test(l)).length;
        const parts: string[] = [];
        if (nmos) parts.push(`${nmos}× nmos_scl`);
        if (pmos) parts.push(`${pmos}× pmos_scl`);
        if (res) parts.push(`${res}× R`);
        if (cap) parts.push(`${cap}× C`);
        if (vsrc) parts.push(`${vsrc}× V/I src`);
        if (parts.length > 0) items.push(parts.join(' · '));
      } else {
        const s3Run = project.runs.find((r) => r.stage_number === 3);
        const s3Val = parseValidation(s3Run);
        if (s3Val.nmos_count || s3Val.pmos_count) {
          items.push(`${s3Val.nmos_count || 0}× nmos_scl · ${s3Val.pmos_count || 0}× pmos_scl · ${s3Val.resistor_count || 0}× R · ${s3Val.capacitor_count || 0}× C`);
        }
      }
    }
    return items;
  })();

  const verilogCode = project.specification?.custom_verilog || `// SCL 1.2µm Autonomous Silicon Compiler
// Status: Awaiting your hardware prompt below.
// Describe any digital or analog circuit (e.g. "8-bit CRC-8 generator", "I2C master", "32-bit ALU")
// and the AI will synthesize IEEE 1364-2001 Verilog + testbench from scratch.`;

  return (
    <div className="flex h-full w-full overflow-hidden bg-zinc-950 text-zinc-100 font-sans">
      {/* 1. LEFT: 7-Stage Physical Design Flow Navigation (288px) */}
      <aside className="w-72 flex-shrink-0 border-r border-zinc-800 bg-zinc-900/90 flex flex-col">
        {/* Brand Header */}
        <div className="p-3.5 border-b border-zinc-800">
          <div className="flex items-center space-x-2">
            <Cpu className="text-blue-500 w-5 h-5 flex-shrink-0" />
            <div>
              <h1 className="font-bold text-xs tracking-wide text-zinc-100">SCL ASIC COMPILER</h1>
              <div className="text-[10px] text-zinc-500 font-mono">1.2µm CMOS Tapeout Engine</div>
            </div>
          </div>
        </div>

        {/* Stage Timeline */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          <div className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase px-2 py-1 font-mono">
            SCL Flow Stages (7)
          </div>
          {project.stages.map((stg) => {
            const isSelected = stg.stage_number === selectedStage;
            const run = project.runs.find(r => r.stage_number === stg.stage_number);
            const passed = run?.status === 'passed';
            const failed = run?.status === 'failed';
            const blocked = run?.status === 'blocked' || stg.tool_status === 'blocked_host_missing';
            const prereqLocked = !passed && !failed && Boolean(getStagePrerequisiteError(stg.stage_number));

            return (
              <button
                key={stg.stage_number}
                onClick={() => handleSelectStage(stg.stage_number)}
                className={`w-full text-left p-2 rounded border transition-colors flex items-center space-x-2.5 font-mono text-xs cursor-pointer ${
                  isSelected 
                    ? 'bg-zinc-800 border-zinc-600 text-white font-semibold' 
                    : 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-850 hover:border-zinc-700 text-zinc-300'
                }`}
              >
                {/* Status Dot */}
                <div className="flex-shrink-0">
                  {passed ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" title="Passed" />
                  ) : failed ? (
                    <span className="w-2 h-2 rounded-full bg-red-400 inline-block" title="Failed" />
                  ) : blocked ? (
                    <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" title="Blocked" />
                  ) : prereqLocked ? (
                    <span title="Prerequisites required" className="inline-flex">
                      <Lock className="w-2.5 h-2.5 text-zinc-600 inline-block" />
                    </span>
                  ) : (
                    <span className="w-2 h-2 rounded-full border border-zinc-600 inline-block" title="Pending" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-[11px] leading-snug">
                    {stg.stage_number}. {stg.name}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-0.5 gap-2">
                    <span className="truncate">{stg.tools.join(' / ')}</span>
                    {run && (
                      <span className="flex-shrink-0">
                        {run.execution_time_ms}ms
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Tool Health & PDK Reference */}
        <div className="p-3 border-t border-zinc-800 bg-zinc-950 font-mono text-[11px] text-zinc-400 space-y-1">
          <div className="text-[10px] uppercase font-bold text-zinc-500">EDA Toolchain</div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>Yosys + scl120.lib</span>
            <span className="text-emerald-400 font-semibold">Ready</span>
          </div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>Icarus Verilog</span>
            <span className="text-emerald-400 font-semibold">Ready</span>
          </div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>OpenROAD / STA / KLayout</span>
            <span className="text-emerald-400 font-semibold">Docker</span>
          </div>
        </div>
      </aside>

      {/* 2. CENTER: Main High-Density Workspace */}
      <main className="flex-1 flex flex-col min-w-0 bg-zinc-950">
        {/* Top Control Bar */}
        <header className="h-12 border-b border-zinc-800 px-4 flex items-center justify-between gap-3 bg-zinc-900 overflow-hidden">
          {/* Design & Node Info */}
          <div className="flex items-center space-x-2.5 text-xs font-mono min-w-0">
            <span className="text-zinc-400 flex-shrink-0">Design:</span>
            <span className="font-semibold text-zinc-100 truncate">
              {project.specification?.custom_top_module || project.name}
            </span>
            <span className="text-zinc-700 flex-shrink-0">|</span>
            <span className="text-zinc-400 flex-shrink-0">PDK:</span>
            <span className="text-zinc-300 flex-shrink-0 whitespace-nowrap">SCL 1.2µm (5V)</span>
            <span className="text-zinc-700 flex-shrink-0">|</span>
            <span className="text-zinc-400 flex-shrink-0">Stage:</span>
            <span className="text-blue-400 font-bold flex-shrink-0">{selectedStage}/7</span>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center space-x-2 flex-shrink-0">
            {/* Flow Switcher */}
            <button
              onClick={() => {
                const nextFlow = project.workflow_type === 'digital' ? 'analog' : 'digital';
                fetch('/api/projects', {
                  method: 'POST',
                  headers: getAuthHeaders(true),
                  body: JSON.stringify({
                    name: nextFlow === 'analog' ? 'Custom Analog IC' : 'Custom Digital ASIC',
                    description: `SCL 1.2µm ${nextFlow.toUpperCase()} Flow`,
                    workflow_type: nextFlow
                  })
                }).then(res => res.json()).then(data => {
                  setProject(data);
                  handleSelectStage(1);
                });
              }}
              className="px-2.5 py-1 rounded text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              Switch to {project.workflow_type === 'digital' ? 'Analog' : 'Digital'}
            </button>

            {/* Upload & Resume */}
            <button
              onClick={() => setResumeModalOpen(true)}
              className="px-2.5 py-1 rounded text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 flex items-center space-x-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileCode className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>

            {/* Run Selected Stage */}
            <button
              onClick={() => runStage(selectedStage)}
              disabled={executing || runningAll}
              className="px-3 py-1 rounded text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-600 flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {executing && !runningAll ? (
                <>
                  <Activity className="w-3.5 h-3.5 animate-spin text-blue-400" />
                  <span>
                    Running Stage {selectedStage}
                    {stageSteps.find((s) => s.status === 'running')
                      ? ` · ${stageSteps.find((s) => s.status === 'running')!.title.slice(0, 28)}...`
                      : '...'}
                  </span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run Stage {selectedStage}</span>
                </>
              )}
            </button>

            {/* Run Full Flow (One-Click) */}
            <button
              onClick={runAllStages}
              disabled={executing || runningAll}
              className="px-3.5 py-1 rounded text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center space-x-1.5 transition-colors cursor-pointer shadow-sm disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className={`w-3.5 h-3.5 ${runningAll ? 'animate-spin' : ''}`} />
              <span>{runningAll ? 'Running All 7...' : 'Run All 7 Stages'}</span>
            </button>

            {/* Toggle Copilot Drawer */}
            <button
              onClick={() => setCopilotOpen(!copilotOpen)}
              className={`p-1.5 rounded text-xs border transition-colors cursor-pointer ${
                copilotOpen
                  ? 'bg-blue-600/20 text-blue-400 border-blue-500/40'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
              }`}
              title="Toggle AI Silicon Compiler"
            >
              <Terminal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Stage Overview Bar */}
        <div className="px-4 py-2 bg-zinc-900/60 border-b border-zinc-800/80 flex items-center justify-between gap-4 text-xs font-mono">
          <div className="flex items-center space-x-3 min-w-0">
            <span className="font-bold text-zinc-200 flex-shrink-0 whitespace-nowrap">
              STAGE {currentStageObj.stage_number}: {currentStageObj.name.toUpperCase()}
            </span>
            <span className="text-zinc-600 flex-shrink-0">|</span>
            <span className="text-zinc-400 flex-shrink-0 whitespace-nowrap">{currentStageObj.tools.join(' / ')}</span>
            <span className="text-zinc-600 flex-shrink-0">|</span>
            <span className="text-zinc-500 truncate">{currentStageObj.description}</span>
          </div>

          <div className="flex items-center space-x-2.5 flex-shrink-0 whitespace-nowrap">
            <button
              onClick={() =>
                askStageAI(
                  undefined,
                  stageRun && (stageRun.status === 'failed' || stageRun.status === 'blocked') ? 'fix' : 'explain'
                )
              }
              disabled={isThinking}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center space-x-1 border transition-colors cursor-pointer disabled:opacity-50 ${
                stageRun && (stageRun.status === 'failed' || stageRun.status === 'blocked')
                  ? 'bg-amber-950/70 hover:bg-amber-900/80 text-amber-300 border-amber-700/60'
                  : 'bg-blue-950/60 hover:bg-blue-900/70 text-blue-300 border-blue-700/50'
              }`}
              title={`Ask AI Assistant about Stage ${selectedStage}`}
            >
              <Sparkles className={`w-3 h-3 ${isThinking ? 'animate-spin' : ''}`} />
              <span>
                {stageRun && (stageRun.status === 'failed' || stageRun.status === 'blocked')
                  ? 'AI Diagnose & Fix'
                  : 'Ask AI'}
              </span>
            </button>

            {stageRun ? (
              stageRun.status === 'passed' ? (
                <span className="text-emerald-400 font-semibold flex items-center space-x-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>PASSED (EXIT 0)</span>
                </span>
              ) : stageRun.status === 'blocked' ? (
                <span className="text-amber-400 font-semibold flex items-center space-x-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>BLOCKED</span>
                </span>
              ) : (
                <span className="text-red-400 font-semibold flex items-center space-x-1">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>FAILED (EXIT {stageRun.exit_code})</span>
                </span>
              )
            ) : (
              <span className="text-zinc-500">READY</span>
            )}
          </div>
        </div>

        {/* Stage Inputs -> Tool -> Outputs Pipeline Strip */}
        <div className="px-4 py-1.5 bg-zinc-950/90 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[10px] uppercase font-bold text-zinc-500 mr-1">Inputs:</span>
            {currentStageObj.input_artifacts.map((rawName) => {
              const resolved = rawName.replace(/<top>/g, topModuleName).replace(/<tb>/g, project.specification?.custom_tb_module || `tb_${topModuleName}`);
              const isPdk = resolved.startsWith('scl120_');
              const isPrompt = resolved.includes('Prompt');
              const matchedArt = !isPdk && !isPrompt
                ? findLatestArtifact(project.artifacts, a => a.name === resolved || (resolved.endsWith('.v') && a.name.endsWith('.v') && a.stage_number < selectedStage))
                : undefined;
              const ready = isPdk || isPrompt || Boolean(matchedArt) || (resolved === 'opamp.cir' && (Boolean(project.specification?.custom_spice) || project.runs.some(r => r.stage_number === 1 && r.status === 'passed'))) || (resolved.endsWith('.v') && Boolean(project.specification?.custom_verilog));

              return matchedArt ? (
                <button
                  key={rawName}
                  type="button"
                  onClick={() => downloadBlobUrl(`/api/artifacts/download?path=${encodeURIComponent(matchedArt.path)}`, matchedArt.name)}
                  title={`Click to download ${matchedArt.name} (${matchedArt.size_bytes.toLocaleString()} B)`}
                  className="px-2 py-0.5 rounded bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border border-emerald-800/60 flex items-center space-x-1 cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>{resolved}</span>
                </button>
              ) : (
                <span
                  key={rawName}
                  title={isPdk ? 'SCL 1.2µm PDK file' : ready ? 'Ready' : 'Run upstream stage to generate'}
                  className={`px-2 py-0.5 rounded border flex items-center space-x-1 ${
                    isPdk
                      ? 'bg-zinc-900 text-zinc-300 border-zinc-700'
                      : ready
                      ? 'bg-emerald-950/30 text-emerald-300 border-emerald-800/50'
                      : 'bg-amber-950/30 text-amber-300 border-amber-800/50'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isPdk ? 'bg-blue-400' : ready ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  <span>{resolved}</span>
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-zinc-400">
            <span className="text-[10px] uppercase font-bold text-zinc-500">Outputs:</span>
            {currentStageObj.output_artifacts.map((outName) => {
              const resolved = outName.replace(/<top>/g, topModuleName).replace(/<tb>/g, project.specification?.custom_tb_module || `tb_${topModuleName}`);
              return (
                <span key={outName} className="px-2 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-800">
                  {resolved}
                </span>
              );
            })}
          </div>
          {stageComponentsSummary.length > 0 && (
            <div className="w-full flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-900 text-[10px] text-zinc-400">
              <span className="uppercase font-bold text-zinc-500 mr-1">Components:</span>
              {stageComponentsSummary.map((item, idx) => (
                <span key={idx} className="px-2 py-0.5 rounded bg-zinc-900/90 text-blue-300 border border-zinc-800">
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Dynamic Stage-Isolated Sub-Navigation */}
        <div className="flex border-b border-zinc-800 bg-zinc-900/60 px-4 text-xs font-medium space-x-2">
          {/* Primary Stage Output Tab */}
          <button
            onClick={() => setStageTab('output')}
            className={`py-2 px-3 border-b-2 transition-colors cursor-pointer text-xs font-mono flex items-center space-x-1.5 ${
              stageTab === 'output'
                ? 'border-blue-500 text-white font-semibold bg-zinc-800/40'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/20'
            }`}
          >
            {selectedStage === 1 && <Code2 className="w-3.5 h-3.5 text-blue-400" />}
            {selectedStage === 2 && <Activity className="w-3.5 h-3.5 text-blue-400" />}
            {selectedStage === 3 && <Cpu className="w-3.5 h-3.5 text-blue-400" />}
            {selectedStage === 4 && <Layers className="w-3.5 h-3.5 text-blue-400" />}
            {selectedStage === 5 && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
            {selectedStage === 6 && <Clock className="w-3.5 h-3.5 text-blue-400" />}
            {selectedStage === 7 && <Package className="w-3.5 h-3.5 text-amber-400" />}
            <span>
              {project.workflow_type === 'analog' ? (
                <>
                  {selectedStage === 1 && '1. Analog Specs & SPICE Netlist'}
                  {selectedStage === 2 && '2. NGSpice Front-End Simulation'}
                  {selectedStage === 3 && '3. Analog Block Layout (GDSII)'}
                  {selectedStage === 4 && '4. 11-Mask Analog DRC & LVS'}
                  {selectedStage === 5 && '5. Parasitic Extraction (PEX)'}
                  {selectedStage === 6 && '6. Post-Layout NGSpice Simulation'}
                  {selectedStage === 7 && '7. Analog PG Release & Tapeout'}
                </>
              ) : (
                <>
                  {selectedStage === 1 && '1. Architecture & Synthesizable RTL'}
                  {selectedStage === 2 && '2. Logic Simulation Waveforms'}
                  {selectedStage === 3 && '3. Synthesized Gate Netlist (SCL 1.2µm)'}
                  {selectedStage === 4 && '4. Silicon Floorplan & DEF Layout'}
                  {selectedStage === 5 && '5. 11-Mask Physical Verification (DRC & LVS)'}
                  {selectedStage === 6 && '6. MCMM Timing Signoff Dashboard'}
                  {selectedStage === 7 && '7. PG Release & Tapeout Manifest'}
                </>
              )}
            </span>
          </button>

          {/* Secondary Tab for Stage 3 (Digital): Formal Logic Equivalence Checking */}
          {project.workflow_type === 'digital' && selectedStage === 3 && (
            <button
              onClick={() => setStageTab('secondary')}
              className={`py-2 px-3 border-b-2 transition-colors cursor-pointer text-xs font-mono flex items-center space-x-1.5 ${
                stageTab === 'secondary'
                  ? 'border-blue-500 text-white font-semibold bg-zinc-800/40'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/20'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-purple-400" />
              <span>Formal LEC Proof (Formality / Conformal)</span>
            </button>
          )}

          {/* Execution Console Tab */}
          <button
            onClick={() => setStageTab('logs')}
            className={`py-2 px-3 border-b-2 transition-colors cursor-pointer text-xs font-mono flex items-center space-x-1.5 ${
              stageTab === 'logs'
                ? 'border-blue-500 text-white font-semibold bg-zinc-800/40'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/20'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-zinc-400" />
            <span>Stage {selectedStage} Execution Console</span>
          </button>

          {/* Stage Artifacts Tab */}
          <button
            onClick={() => setStageTab('artifacts')}
            className={`py-2 px-3 border-b-2 transition-colors cursor-pointer text-xs font-mono flex items-center space-x-1.5 ${
              stageTab === 'artifacts'
                ? 'border-blue-500 text-white font-semibold bg-zinc-800/40'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/20'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-zinc-400" />
            <span>Artifacts ({stageArtifacts.length})</span>
          </button>
        </div>

        {/* Main Canvas Views - Strict Stage Isolation */}
        <div className="flex-1 p-4 overflow-y-auto space-y-4">
          {/* Live Stage Execution Progress & Tool Stream */}
          <ReasoningTrace
            isStreaming={executing}
            steps={stageSteps}
            thinkingText={stageLiveLog}
            elapsedSec={stageElapsed}
            activeLabel={runningAll ? 'Executing 7-Stage Silicon Flow...' : `Executing Stage ${selectedStage}...`}
            doneLabel={`Stage execution completed in ${stageElapsed.toFixed(1)}s · ${stageSteps.length} steps`}
          />

          {/* PRIMARY DELIVERABLE VIEW */}
          {stageTab === 'output' && (
            <>
              {/* STAGE 1: Hardware Architecture & RTL */}
              {selectedStage === 1 && (
                <div className="grid grid-cols-12 gap-4">
                  {/* Architecture Specifications */}
                  <div className="col-span-5 bg-zinc-900 border border-zinc-800 rounded-lg p-3.5 font-mono text-xs">
                    <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
                      <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                        <Settings2 className="w-3.5 h-3.5 text-blue-400" />
                        <span>Specification (Rev {project.specification_revision})</span>
                      </span>
                      <span className="text-[10px] text-zinc-500">SCL 1.2µm CMOS</span>
                    </div>
                    <div className="space-y-1.5 overflow-x-auto max-h-[440px]">
                      {Object.entries(project.specification || {}).map(([key, val]) => {
                        if (key.startsWith('custom_') || val === null || val === undefined) return null;
                        return (
                          <div key={key} className="flex justify-between border-b border-zinc-800/40 pb-1 text-[11px]">
                            <span className="text-zinc-400">{key}:</span>
                            <span className="text-zinc-100 font-semibold text-right">
                              {Array.isArray(val) ? val.join(', ') : String(val)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Synthesizable Verilog RTL / SPICE Live Editor */}
                  <div className="col-span-7 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col font-mono text-xs">
                    <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-2 text-zinc-300 min-w-0">
                        <Code2 className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                        <span className="font-semibold text-xs truncate">
                          {project.workflow_type === 'analog'
                            ? 'opamp.cir (SPICE Netlist Editor)'
                            : project.specification?.custom_top_module
                              ? `${project.specification.custom_top_module}.v (RTL Editor)`
                              : 'design.v (RTL Editor)'}
                        </span>
                        {rtlDirty && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/70 text-amber-300 border border-amber-800/60">
                            Unsaved
                          </span>
                        )}
                      </div>
                      <div className="flex items-center space-x-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={saveSourceCode}
                          disabled={!rtlDirty || !rtlDraft.trim() || savingRtl}
                          className={`px-2.5 py-1 rounded flex items-center space-x-1 text-[11px] font-semibold border transition-colors ${
                            !rtlDirty || !rtlDraft.trim() || savingRtl
                              ? 'bg-zinc-900 text-zinc-500 border-zinc-800 cursor-not-allowed'
                              : 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500 cursor-pointer'
                          }`}
                        >
                          <Save className="w-3 h-3" />
                          <span>{savingRtl ? 'Saving...' : 'Save'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(rtlDraft || verilogCode)}
                          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 flex items-center space-x-1 text-[11px] cursor-pointer"
                        >
                          {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      value={rtlDraft}
                      onChange={(e) => {
                        setRtlDraft(e.target.value);
                        setRtlDirty(true);
                      }}
                      spellCheck={false}
                      placeholder={
                        project.workflow_type === 'analog'
                          ? '* Paste or write your SCL 1.2um SPICE netlist here, then click Save...'
                          : '// Paste or write your synthesizable Verilog RTL here, then click Save...\nmodule my_design(\n  input clk,\n  input rst,\n  output reg [7:0] out\n);\nendmodule'
                      }
                      className="w-full h-[440px] p-3 bg-zinc-950 text-zinc-200 text-[11px] leading-relaxed font-mono resize-none focus:outline-none focus:ring-1 focus:ring-blue-500/40"
                    />
                  </div>
                </div>
              )}

              {/* ANALOG FLOW STAGES 2-6 */}
              {project.workflow_type === 'analog' && selectedStage >= 2 && selectedStage <= 6 && (
                <AnalogStageView
                  stageNumber={selectedStage}
                  stageName={currentStageObj.name}
                  tools={currentStageObj.tools}
                  supplyVoltageV={Number(project.specification?.supply_voltage_v ?? 5.0)}
                  spiceText={String(project.specification?.custom_spice || '')}
                  stageRun={stageRun}
                  stageVal={stageVal}
                  layoutVal={parseValidation(project.runs.find((r) => r.stage_number === 3))}
                  artifactCount={stageArtifacts.length}
                />
              )}

              {/* STAGE 2 (Digital): Waveforms */}
              {project.workflow_type === 'digital' && selectedStage === 2 && (
                <div className="space-y-3">
                  {stageRun?.status === 'failed' && (
                    <div className="bg-red-950/40 border border-red-800/70 rounded-lg p-3 flex items-center justify-between font-mono text-xs">
                      <div>
                        <div className="text-red-300 font-semibold">Icarus Verilog Simulation Failed</div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">
                          Auto-repair RTL &amp; testbench mismatches with AI + iverilog verification, then re-run Stage 2.
                        </div>
                      </div>
                      <button
                        onClick={handleFixSim}
                        disabled={executing || runningAll}
                        className="px-3 py-1.5 rounded bg-red-600/30 hover:bg-red-600/50 text-red-200 border border-red-700/70 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {executing ? 'Fixing...' : 'Auto-Fix RTL & Testbench'}
                      </button>
                    </div>
                  )}
                  <InteractiveWaveformViewer vcdContent={vcdData} loading={vcdLoading} />
                </div>
              )}

              {/* STAGE 3 (Digital): Design Synthesis & Gate Netlist */}
              {project.workflow_type === 'digital' && selectedStage === 3 && (() => {
                const totalCells = stageVal.total_standard_cells ?? 0;
                const breakdown: Record<string, number> = stageVal.mapped_cell_breakdown || {};
                const breakdownEntries = Object.entries(breakdown);
                const lecStatus = stageVal.formal_lec_status;
                const lecPassed = lecStatus === 'PROVED' || lecStatus === 'EQUIVALENT' || lecStatus === 'PASSED';
                return (
                <div className="space-y-4 font-mono text-xs">
                  {/* Synthesis Metrics Bar */}
                  <div className="grid grid-cols-4 gap-3">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="text-[10px] text-zinc-500 uppercase">Mapped Standard Cells</div>
                      <div className="text-lg font-bold text-zinc-100 mt-1">
                        {stageRun ? `${totalCells.toLocaleString()} Gates` : 'Not Run'}
                      </div>
                      <div className="text-[10px] text-emerald-400 mt-0.5">SCL 1.2µm Standard Cell Library</div>
                    </div>
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="text-[10px] text-zinc-500 uppercase">Synthesis Status</div>
                      <div className={`text-lg font-bold mt-1 ${
                        stageRun?.status === 'passed' ? 'text-emerald-400' :
                        stageRun?.status === 'failed' ? 'text-red-400' : 'text-zinc-400'
                      }`}>
                        {stageRun ? stageRun.status.toUpperCase() : 'PENDING'}
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {stageRun ? `${stageRun.execution_time_ms} ms · Yosys` : 'Run Stage 3 to synthesize'}
                      </div>
                    </div>
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="text-[10px] text-zinc-500 uppercase">Cell Breakdown</div>
                      {breakdownEntries.length > 0 ? (
                        <div className="text-[11px] text-zinc-200 font-semibold mt-1 leading-snug">
                          {breakdownEntries.slice(0, 6).map(([cell, cnt]) => `${cell}: ${cnt}`).join(' | ')}
                        </div>
                      ) : (
                        <div className="text-xs text-zinc-500 mt-1">
                          {stageRun ? 'No standard cells mapped' : 'Awaiting synthesis'}
                        </div>
                      )}
                    </div>
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col justify-between">
                      <div className="text-[10px] text-zinc-500 uppercase">Formal Verification</div>
                      <div className={`flex items-center space-x-1.5 font-bold text-xs mt-1 ${
                        !stageRun ? 'text-zinc-400' : lecPassed ? 'text-purple-400' : 'text-amber-400'
                      }`}>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>{stageRun ? (lecStatus || 'COMPLETED') : 'PENDING'}</span>
                      </div>
                      <button
                        onClick={() => setStageTab('secondary')}
                        className="text-[10px] text-blue-400 hover:underline text-left mt-1 cursor-pointer"
                      >
                        View Formal LEC Report &rarr;
                      </button>
                    </div>
                  </div>

                  {/* Synthesized Verilog Netlist Viewer */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col">
                    <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between">
                      <div className="flex items-center space-x-2 text-zinc-300">
                        <Cpu className="w-3.5 h-3.5 text-blue-400" />
                        <span className="font-semibold text-xs">{topModuleName}_synth_scl120.v (Synthesized Gate Netlist)</span>
                      </div>
                      <button
                        onClick={() => copyToClipboard(synthNetlist || verilogCode)}
                        className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 flex items-center space-x-1 text-[11px] cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="p-3 bg-zinc-950 text-zinc-200 text-[11px] leading-relaxed overflow-auto max-h-[460px] select-text">
                      {synthNetlist || `// No synthesized netlist yet.\n// Click "Run Stage 3" to synthesize ${topModuleName} with Yosys + scl120_stdcells.lib.`}
                    </pre>
                  </div>
                </div>
                );
              })()}

              {/* STAGE 4 (Digital): Placement & Routing (Silicon Floorplan) */}
              {project.workflow_type === 'digital' && selectedStage === 4 && (
                <InteractiveGDSViewer
                  defContent={defData}
                  loading={defLoading}
                  onSelectSignal={() => handleSelectStage(2)}
                  statsJson={Object.keys(stageVal).length > 0 ? stageVal : undefined}
                />
              )}

              {/* STAGE 5 (Digital): DRC, LVS & PEX Signoff */}
              {project.workflow_type === 'digital' && selectedStage === 5 && (() => {
                const drcViolations = stageVal.drc_violations;
                const drcClean = stageRun && drcViolations === 0;
                const lvsMatched = stageVal.lvs_matched;
                const defInstances = stageVal.def_instances;
                return (
                <div className="space-y-4 font-mono text-xs">
                  {/* Physical Verification Header */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className={`bg-zinc-900 border rounded-lg p-3 ${
                      !stageRun ? 'border-zinc-800' : drcClean ? 'border-emerald-900/50' : 'border-red-900/60'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-zinc-400 uppercase font-semibold">Design Rule Check (DRC)</span>
                        {!stageRun ? (
                          <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px] font-bold">PENDING</span>
                        ) : drcClean ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 text-[10px] font-bold">CLEAN (0 ERRORS)</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-red-950 text-red-400 border border-red-800 text-[10px] font-bold">{drcViolations ?? '?'} VIOLATIONS</span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-zinc-100 mt-2">11/11 SCL Mask Layers</div>
                      <div className="flex items-center justify-between mt-0.5">
                        <span className="text-[10px] text-zinc-500">KLayout 11-mask SCL 1.2µm deck</span>
                        {stageRun && !drcClean && (
                          <button
                            onClick={handleFixDrc}
                            disabled={executing || runningAll}
                            className="px-2 py-0.5 rounded bg-red-600/20 hover:bg-red-600/40 text-red-300 border border-red-700/60 text-[10px] font-semibold transition-colors disabled:opacity-50"
                          >
                            {executing ? 'Fixing...' : 'Auto-Fix DRC'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={`bg-zinc-900 border rounded-lg p-3 ${
                      !stageRun ? 'border-zinc-800' : lvsMatched ? 'border-emerald-900/50' : 'border-amber-900/50'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-zinc-400 uppercase font-semibold">Layout vs Schematic (LVS)</span>
                        {!stageRun ? (
                          <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px] font-bold">PENDING</span>
                        ) : lvsMatched ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 text-[10px] font-bold">MATCHED</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800 text-[10px] font-bold">CHECK LOG</span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-zinc-100 mt-2">
                        {stageRun ? `DEF Instances: ${defInstances ?? '—'}` : 'Awaiting Stage 5'}
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">Gate Netlist vs Placed DEF</div>
                    </div>

                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-zinc-400 uppercase font-semibold">GDSII Stream</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          stageRun?.status === 'passed'
                            ? 'bg-blue-950 text-blue-400 border border-blue-800'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}>
                          {stageRun?.status === 'passed' ? 'GENERATED' : 'PENDING'}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-zinc-100 mt-2">
                        {stageRun ? `${stageRun.execution_time_ms} ms` : 'Not Run'}
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">layout_pre_tapeout.gds</div>
                    </div>
                  </div>

                  {/* Verified Silicon Layout Preview (DRC & LVS Target) */}
                  {defData && (
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
                        <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                          <Layers className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Verified Silicon Layout (layout_pre_tapeout.gds / DEF)</span>
                        </span>
                        <span className={`text-[10px] font-bold ${drcClean ? 'text-emerald-400' : 'text-zinc-400'}`}>
                          {drcClean ? 'DRC CLEAN · LVS VERIFIED' : 'Awaiting KLayout Signoff'}
                        </span>
                      </div>
                      <InteractiveGDSViewer
                        defContent={defData}
                        statsJson={parseValidation(project.runs.find(r => r.stage_number === 4))}
                        stdCellBreakdown={parseValidation(project.runs.find(r => r.stage_number === 3)).mapped_cell_breakdown}
                        loading={defLoading}
                      />
                    </div>
                  )}

                  {/* 11-Mask SCL Design Rule Verification Matrix */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 font-semibold text-zinc-300 flex items-center justify-between">
                      <span>SCL 1.2µm PDK 11-MASK LAYER PHYSICAL VERIFICATION CHECKLIST</span>
                      <span className="text-[10px] text-zinc-500">scl120_drc.drc</span>
                    </div>
                    <table className="eda-table text-[11px]">
                      <thead>
                        <tr>
                          <th>Mask #</th>
                          <th>Layer Name</th>
                          <th>Design Rule Criteria</th>
                          <th>Nominal Value</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          { mask: 1, name: 'DIFF (Active Diffusion)', rule: 'Min active width / spacing', nominal: '1.20 µm / 1.80 µm', keys: ['DIFF.W', 'DIFF.S'] },
                          { mask: 2, name: 'NWELL (Twin-Well CMOS)', rule: 'N-Well width / spacing to P-Well', nominal: '3.50 µm / 4.00 µm', keys: ['NWELL.W', 'WELL.S'] },
                          { mask: 3, name: 'PWELL (Twin-Well CMOS)', rule: 'P-Well width / spacing to N-Well', nominal: '3.50 µm / 4.00 µm', keys: ['PWELL.W', 'WELL.S'] },
                          { mask: 4, name: 'POLY (Polysilicon Gate)', rule: 'Gate length L / min spacing', nominal: '1.20 µm / 1.20 µm', keys: ['POLY.W', 'POLY.S'] },
                          { mask: 5, name: 'CONT (Contact Cut)', rule: 'Square contact cut dimensions', nominal: '1.20 µm × 1.20 µm', keys: ['CONT.W', 'CONT.S'] },
                          { mask: 6, name: 'METAL1 (Interconnect 1)', rule: 'Width / spacing / sheet res', nominal: '1.80 µm / 1.80 µm / 0.08 Ω/sq', keys: ['METAL1.W', 'METAL1.S'] },
                          { mask: 7, name: 'VIA1 (Interlayer Via 1)', rule: 'Square via cut dimensions', nominal: '1.20 µm × 1.20 µm', keys: ['VIA1.W', 'VIA1.S'] },
                          { mask: 8, name: 'METAL2 (Interconnect 2)', rule: 'Width / spacing / sheet res', nominal: '2.40 µm / 2.00 µm / 0.05 Ω/sq', keys: ['METAL2.W', 'METAL2.S'] },
                          { mask: 9, name: 'PASSIV (Passivation Window)', rule: 'Overglass opening', nominal: 'Layer (9, 0)', keys: [] },
                          { mask: 10, name: 'PAD (Bond Pad Window)', rule: 'Bond pad opening', nominal: 'Layer (10, 0)', keys: [] },
                          { mask: 11, name: 'ESD (ESD Implant Layer)', rule: 'ESD implant mask', nominal: 'Layer (11, 0)', keys: [] },
                        ].map((m) => {
                          const byRule = (stageVal.drc_by_rule || {}) as Record<string, number>;
                          const layerViol = m.keys.reduce((acc, k) => acc + (byRule[k] || 0), 0);
                          return (
                          <tr key={m.mask}>
                            <td className="text-zinc-500 font-bold">{m.mask}</td>
                            <td className="text-zinc-200 font-semibold">{m.name}</td>
                            <td className="text-zinc-400">{m.rule}</td>
                            <td className="text-zinc-300">{m.nominal}</td>
                            <td>
                              {!stageRun ? (
                                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-bold text-[10px]">PENDING</span>
                              ) : layerViol === 0 ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-400 font-bold text-[10px]">PASS (0)</span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-red-950 text-red-400 font-bold text-[10px]">{layerViol} VIOLATIONS</span>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* DRC Log File Viewer */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col">
                    <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-300">
                      <div className="flex items-center space-x-2">
                        <FileText className="w-3.5 h-3.5 text-blue-400" />
                        <span className="font-semibold text-xs">drc_lvs_report.rpt (KLayout Signoff Log)</span>
                      </div>
                      <span className={`text-[10px] font-semibold ${
                        !stageRun ? 'text-zinc-500' : drcClean ? 'text-emerald-400' : 'text-red-400'
                      }`}>
                        {!stageRun ? 'NOT RUN YET' : drcClean ? '0 VIOLATIONS FOUND' : `${drcViolations} VIOLATIONS`}
                      </span>
                    </div>
                    <pre className="p-3 bg-zinc-950 text-zinc-300 text-[11px] leading-relaxed overflow-auto max-h-[300px] select-text">
                      {drcReport || stageRun?.stdout || '// No DRC/LVS report generated yet.\n// Run Stage 5 after Stage 4 (Placement & Routing) to execute KLayout 11-mask DRC & LVS.'}
                    </pre>
                  </div>
                </div>
                );
              })()}

              {/* STAGE 6 (Digital): Static Timing Analysis Signoff (MCMM) */}
              {project.workflow_type === 'digital' && selectedStage === 6 && (() => {
                const mcmmCorners = stageVal.mcmm_corners as Record<string, any> | undefined;
                const clkPeriod = Number(stageVal.clock_period_ns || (1000.0 / Math.max(1, Number(project.specification?.clock_frequency_mhz || 20))));
                return (
                  <div className="space-y-4 font-mono text-xs">
                    {mcmmCorners ? (
                      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
                        <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-300">
                          <span className="font-semibold">OpenSTA Multi-Corner Multi-Mode (MCMM) Results</span>
                          <span className="text-[10px] text-zinc-400">Clock Period: {clkPeriod.toFixed(2)} ns</span>
                        </div>
                        <table className="eda-table text-[11px]">
                          <thead>
                            <tr>
                              <th>Corner</th>
                              <th>PVT</th>
                              <th>Mode</th>
                              <th>Worst Slack</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Object.entries(mcmmCorners).map(([key, c]) => (
                              <tr key={key}>
                                <td className="text-zinc-200 font-semibold">{c.corner || key}</td>
                                <td className="text-zinc-400">{c.voltage_v}V · {c.temperature_c}°C</td>
                                <td className="text-zinc-400">{c.path_delay_mode}</td>
                                <td className="text-zinc-100 font-semibold">{c.worst_slack_ns} ns</td>
                                <td>
                                  <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                    c.status === 'MET' ? 'bg-emerald-950 text-emerald-400' : 'bg-red-950 text-red-400'
                                  }`}>
                                    {c.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 text-zinc-400">
                        OpenSTA MCMM has not been executed yet — click <span className="text-zinc-200 font-semibold">Run Stage 6</span> to compute real WCS / TYP / BCF timing slacks.
                      </div>
                    )}
                    <InteractiveTimingCycleViewer
                      clockPeriodNs={clkPeriod}
                      mcmmCorners={mcmmCorners}
                      timingReport={timingReport || stageRun?.stdout || ''}
                    />
                  </div>
                );
              })()}

              {/* STAGE 7 (Digital & Analog): PG Release & Tapeout Manifest */}
              {selectedStage === 7 && (() => {
                const gdsArt = [...project.artifacts].reverse().find(a => a.name.endsWith('.gds'));
                const layoutRun = project.runs.find(
                  r => r.stage_number === (project.workflow_type === 'analog' ? 3 : 4)
                );
                const layoutVal = parseValidation(layoutRun);
                const passedCount = project.stages.filter(s => project.runs.some(r => r.stage_number === s.stage_number && r.status === 'passed')).length;
                const allPassed = passedCount === project.stages.length;
                return (
                <div className="space-y-4 font-mono text-xs">
                  {/* Tapeout Release Status Header */}
                  <div className={`bg-gradient-to-r ${
                    allPassed ? 'from-emerald-950/60 border-emerald-800/80' : 'from-zinc-900 border-zinc-800'
                  } to-zinc-900 border rounded-lg p-4 flex items-center justify-between`}>
                    <div>
                      <div className="flex items-center space-x-2">
                        <Package className={`w-5 h-5 ${allPassed ? 'text-emerald-400' : 'text-blue-400'}`} />
                        <span className={`text-sm font-bold uppercase tracking-wide ${
                          allPassed ? 'text-emerald-300' : 'text-zinc-200'
                        }`}>
                          {allPassed
                            ? 'Tapeout Signoff & Foundry Delivery Package Ready'
                            : `Tapeout Readiness (${passedCount}/${project.stages.length} Stages Passed)`}
                        </span>
                      </div>
                      <p className="text-zinc-400 text-[11px] mt-1">
                        {allPassed
                          ? `All ${project.stages.length} SCL 1.2µm stages passed and verified.`
                          : 'Complete all stages (or click Run All 7 Stages) to finalize the GDSII tapeout package.'}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        downloadBlobUrl(
                          `/api/projects/${encodeURIComponent(project.id)}/download-bundle`,
                          `${(project.name || 'project').replace(/[^a-zA-Z0-9_-]+/g, '_')}_tapeout_bundle.zip`
                        );
                      }}
                      disabled={project.artifacts.length === 0}
                      className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold text-xs flex items-center space-x-2 cursor-pointer shadow-lg shadow-emerald-950"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Tapeout Bundle (.zip)</span>
                    </button>
                  </div>

                  {/* Tapeout Milestones Checklist */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3.5 space-y-2.5">
                      <div className="font-semibold text-zinc-200 border-b border-zinc-800 pb-2 flex items-center justify-between">
                        <span>Pipeline Verification Milestones</span>
                        <span className={`text-[10px] font-bold ${allPassed ? 'text-emerald-400' : 'text-amber-400'}`}>
                          {passedCount}/{project.stages.length} PASSED
                        </span>
                      </div>
                      {project.stages.map((stg) => {
                        const r = project.runs.find(run => run.stage_number === stg.stage_number);
                        const ok = r?.status === 'passed';
                        const fail = r?.status === 'failed';
                        return (
                          <button
                            key={stg.stage_number}
                            onClick={() => handleSelectStage(stg.stage_number)}
                            className="w-full text-left flex items-start space-x-2 text-[11px] pb-1.5 px-1.5 py-1 rounded hover:bg-zinc-800/60 border-b border-zinc-800/40 transition-colors cursor-pointer"
                            title={`Jump to Stage ${stg.stage_number}: ${stg.name}`}
                          >
                            {ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 flex-shrink-0" />
                            ) : fail ? (
                              <XCircle className="w-3.5 h-3.5 text-red-400 mt-0.5 flex-shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-zinc-500 mt-0.5 flex-shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-zinc-200">
                                Stage {stg.stage_number}: {stg.name}
                              </div>
                              <div className="text-[10px] text-zinc-500 truncate">
                                {r ? `${r.tool_name} · ${r.status.toUpperCase()} (${r.execution_time_ms} ms)` : 'Pending execution'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3.5 space-y-3">
                      <div className="font-semibold text-zinc-200 border-b border-zinc-800 pb-2 flex items-center justify-between">
                        <span>GDSII Stream File Specifications</span>
                        <span className="text-[10px] text-zinc-500">{gdsArt ? `${gdsArt.size_bytes.toLocaleString()} bytes` : 'Not generated'}</span>
                      </div>

                      <div className="space-y-2 text-[11px]">
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                          <span className="text-zinc-400">Stream File:</span>
                          <span className="text-zinc-100 font-bold">{gdsArt ? gdsArt.name : `${topModuleName}.gds (Pending)`}</span>
                        </div>
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                          <span className="text-zinc-400">Die Dimension:</span>
                          <span className="text-zinc-100 font-bold">
                            {layoutVal.die_width_um ? `${layoutVal.die_width_um} µm × ${layoutVal.die_height_um} µm` : 'Pending Layout'}
                          </span>
                        </div>
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                          <span className="text-zinc-400">Target Process:</span>
                          <span className="text-zinc-100 font-bold">SCL 1.2µm Twin-Well CMOS</span>
                        </div>
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                          <span className="text-zinc-400">Core Voltage (VDD):</span>
                          <span className="text-zinc-100 font-bold">{project.specification?.supply_voltage_v ?? 5.0} V</span>
                        </div>
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                          <span className="text-zinc-400">Mask Layer Count:</span>
                          <span className="text-zinc-100 font-bold">11 Mask Layers</span>
                        </div>
                        <div className="flex justify-between border-b border-zinc-800/40 pb-1 gap-2">
                          <span className="text-zinc-400 flex-shrink-0">GDSII SHA-256:</span>
                          <span className="text-zinc-400 text-[10px] font-mono truncate">
                            {gdsArt ? gdsArt.sha256 : 'Pending GDSII stream-out'}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2">
                        <div className="text-[10px] text-zinc-500 uppercase font-semibold mb-1">
                          Generated Delivery Package Contents ({project.artifacts.length} files):
                        </div>
                        <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 text-[10px] text-zinc-400 space-y-1 max-h-[150px] overflow-y-auto">
                          {project.artifacts.length > 0 ? (
                            project.artifacts.map((a) => (
                              <div key={a.id} className="flex justify-between">
                                <span>&bull; Stage {a.stage_number}: {a.name}</span>
                                <span className="text-zinc-500">{a.size_bytes.toLocaleString()} B</span>
                              </div>
                            ))
                          ) : (
                            <div className="text-zinc-500">No artifacts generated yet.</div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Final Tapeout Silicon Die Preview */}
                  {project.workflow_type === 'digital' && defData && (
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
                        <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                          <Layers className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Final Tapeout Die Preview ({gdsArt ? gdsArt.name : `${topModuleName}.gds`})</span>
                        </span>
                        <span className="text-[10px] text-zinc-400">SCL 1.2µm · 11-Mask Seal Ring Ready</span>
                      </div>
                      <InteractiveGDSViewer
                        defContent={defData}
                        statsJson={layoutVal}
                        stdCellBreakdown={parseValidation(project.runs.find(r => r.stage_number === 3)).mapped_cell_breakdown}
                        loading={defLoading}
                      />
                    </div>
                  )}

                  {project.workflow_type === 'analog' && Array.isArray(layoutVal.devices) && layoutVal.devices.length > 0 && (() => {
                    const dieW = Number(layoutVal.die_width_um || 100);
                    const dieH = Number(layoutVal.die_height_um || 80);
                    const devs = layoutVal.devices as { name: string; type: string; w_um: number; l_um: number; bbox_um: [number, number, number, number] }[];
                    return (
                      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                        <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
                          <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                            <Layers className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Final Analog Tapeout Die ({layoutVal.top_cell || 'ANALOG_TOP'} · {dieW}×{dieH} µm)</span>
                          </span>
                          <span className="text-[10px] text-emerald-400">{devs.length} Devices · {gdsArt ? gdsArt.name : 'analog_layout.gds'}</span>
                        </div>
                        <div className="bg-[#070709] border border-zinc-800 rounded p-2 flex justify-center">
                          <svg viewBox={`0 0 ${dieW} ${dieH}`} className="w-full max-h-[240px]">
                            <rect x={0} y={0} width={dieW} height={dieH} fill="#0a0a0d" stroke="#10b981" strokeWidth={0.8} />
                            <rect x={2} y={2} width={Math.max(10, dieW - 4)} height={3} fill="#ef444444" stroke="#ef4444" strokeWidth={0.4} />
                            <rect x={2} y={dieH - 5} width={Math.max(10, dieW - 4)} height={3} fill="#3b82f644" stroke="#3b82f6" strokeWidth={0.4} />
                            {devs.map((d) => {
                              const [x1, y1, x2, y2] = d.bbox_um;
                              const w = Math.max(2, x2 - x1);
                              const h = Math.max(2, y2 - y1);
                              const svgY = dieH - y2;
                              const isNmos = d.type.toLowerCase() === 'nmos';
                              return (
                                <g key={d.name}>
                                  <rect x={x1} y={svgY} width={w} height={h} fill={isNmos ? '#38bdf822' : '#f43f5e22'} stroke={isNmos ? '#38bdf8' : '#f43f5e'} strokeWidth={0.7} rx={0.6} />
                                  <text x={x1 + w / 2} y={svgY + h / 2 + 1.4} textAnchor="middle" fill="#f4f4f5" fontSize={Math.min(4, h * 0.35)} fontFamily="monospace">
                                    {d.name}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                );
              })()}
            </>
          )}

          {/* SECONDARY VIEW: Formal LEC Proof (Stage 3) */}
          {project.workflow_type === 'digital' && stageTab === 'secondary' && selectedStage === 3 && (
            <div className="space-y-4 font-mono text-xs">
              <div className="bg-purple-950/40 border border-purple-800 rounded-lg p-3 flex items-center justify-between">
                <div className="flex items-center space-x-2 text-purple-300">
                  <ShieldAlert className="w-4 h-4 text-purple-400" />
                  <span className="font-semibold text-xs">
                    Yosys SAT Formal Logic Equivalence Checking (LEC)
                  </span>
                </div>
                <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                  !stageRun ? 'bg-zinc-800 text-zinc-400' :
                  (stageVal.formal_lec_status === 'PROVED' || stageVal.formal_lec_status === 'EQUIVALENT' || stageVal.formal_lec_status === 'PASSED')
                    ? 'bg-purple-900 text-purple-200'
                    : 'bg-amber-900 text-amber-200'
                }`}>
                  {stageRun ? (stageVal.formal_lec_status || 'COMPLETED') : 'PENDING'}
                </span>
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col">
                <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-300">
                  <div className="flex items-center space-x-2">
                    <FileText className="w-3.5 h-3.5 text-purple-400" />
                    <span className="font-semibold text-xs">{topModuleName}_lec_proof.rpt (Formal Verification Certificate)</span>
                  </div>
                  <button
                    onClick={() => copyToClipboard(lecReport)}
                    className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 flex items-center space-x-1 text-[11px] cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-4 bg-zinc-950 text-zinc-300 text-[11px] leading-relaxed overflow-auto max-h-[480px] select-text">
                  {lecReport || `// No Formal LEC report generated yet.\n// Run Stage 3 (Design Synthesis) to generate ${topModuleName}_lec_proof.rpt.`}
                </pre>
              </div>
            </div>
          )}

          {/* EXECUTION CONSOLE VIEW */}
          {stageTab === 'logs' && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden font-mono text-xs">
              <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-400">
                <span>STAGE {selectedStage} EXECUTION TERMINAL</span>
                <span>{stageRun ? `${stageRun.execution_time_ms} ms` : 'Idle'}</span>
              </div>
              <div className="p-4 bg-zinc-950 text-zinc-300 space-y-3 max-h-[460px] overflow-auto">
                <div>
                  <div className="text-zinc-500 text-[10px] uppercase font-bold mb-1">// STDOUT:</div>
                  <pre className="text-[11px] text-zinc-200 whitespace-pre-wrap">
                    {stageRun?.stdout || '(No stdout logged yet. Run this stage to execute.)'}
                  </pre>
                </div>
                {stageRun?.stderr && stageRun.stderr.trim().length > 0 && (
                  <div className="pt-2 border-t border-zinc-900">
                    <div className="text-red-400 text-[10px] uppercase font-bold mb-1">// STDERR:</div>
                    <pre className="text-[11px] text-red-300 whitespace-pre-wrap">
                      {stageRun.stderr.trim()}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ARTIFACTS REGISTRY VIEW */}
          {stageTab === 'artifacts' && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
              <table className="eda-table font-mono text-xs">
                <thead>
                  <tr>
                    <th>Artifact Name</th>
                    <th>Type</th>
                    <th>Size (Bytes)</th>
                    <th>SHA-256 Checksum</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {stageArtifacts.length > 0 ? (
                    stageArtifacts.map((art) => (
                      <tr key={art.id}>
                        <td className="text-zinc-200 font-semibold">{art.name}</td>
                        <td className="text-zinc-400 uppercase">{art.artifact_type}</td>
                        <td className="text-zinc-400">{art.size_bytes.toLocaleString()}</td>
                        <td className="text-zinc-500 text-[11px] font-mono">{art.sha256.substring(0, 20)}...</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() =>
                              downloadBlobUrl(
                                `/api/artifacts/download?path=${encodeURIComponent(art.path)}`,
                                art.name
                              )
                            }
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="text-center py-8 text-zinc-500 font-mono text-xs">
                        No artifacts generated for Stage {selectedStage} yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 3. BOTTOM: Hardware Architecture Prompt Bar */}
        <WatermelonChatInput
          value={inputMsg}
          onChange={setInputMsg}
          onSubmit={() => sendHardwarePrompt(inputMsg)}
          loading={executing || isThinking}
        />
      </main>

      {/* 4. RIGHT: Collapsible Silicon Architect Copilot Log (320px) */}
      {copilotOpen && (
        <aside className="w-72 xl:w-80 flex-shrink-0 border-l border-zinc-800 bg-zinc-900 flex flex-col font-mono text-xs">
          {/* Header */}
          <div className="p-3 border-b border-zinc-800 flex items-center justify-between bg-zinc-950">
            <div className="flex items-center space-x-1.5 text-zinc-200 font-semibold">
              <Terminal className="w-3.5 h-3.5 text-blue-400" />
              <span>AI Silicon Compiler</span>
            </div>
            <button
              onClick={() => setCopilotOpen(false)}
              className="p-1 rounded text-zinc-500 hover:text-zinc-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Stage-Aware AI Quick Actions */}
          <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-950/60 flex flex-wrap gap-1.5">
            <button
              onClick={() => askStageAI(`Explain Stage ${selectedStage} (${currentStageObj.name}) in simple terms: what inputs it takes, what it ran, and what the results mean.`, 'explain')}
              disabled={isThinking}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] border border-zinc-700 cursor-pointer disabled:opacity-50"
            >
              Explain Stage {selectedStage}
            </button>
            <button
              onClick={() => askStageAI(`Analyze the metrics, PPA/analog numbers, and warnings from Stage ${selectedStage} (${currentStageObj.name}) and suggest improvements.`, 'explain')}
              disabled={isThinking}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-blue-300 text-[10px] border border-zinc-700 cursor-pointer disabled:opacity-50"
            >
              Analyze Metrics
            </button>
            <button
              onClick={() => askStageAI(`Check Stage ${selectedStage} (${currentStageObj.name}) logs for any errors, DRC/LVS/timing issues, and fix if needed.`, 'fix')}
              disabled={isThinking}
              className="px-2 py-1 rounded bg-amber-950/50 hover:bg-amber-900/60 text-amber-300 text-[10px] border border-amber-800/50 cursor-pointer disabled:opacity-50"
            >
              Diagnose &amp; Fix
            </button>
          </div>

          {/* Conversation Messages & Live Thinking Trace */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {project.messages.map((m) => {
              const isUser = m.sender === 'user';
              return (
                <div key={m.id} className="space-y-1">
                  <div className="text-[10px] text-zinc-500 uppercase font-semibold">
                    {isUser ? '> Hardware Lead' : '< AI Silicon Compiler'}
                  </div>
                  <div className={`p-2.5 rounded text-[11px] leading-relaxed border space-y-1.5 ${
                    isUser
                      ? 'bg-zinc-800/80 border-zinc-700 text-zinc-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                  }`}>
                    {m.content.split(/\r?\n/).map((line, lIdx) => {
                      const trimmed = line.trim();
                      if (!trimmed) return <div key={lIdx} className="h-1" />;
                      const formatInline = (txt: string) =>
                        txt.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, pIdx) => {
                          if (part.startsWith('**') && part.endsWith('**')) {
                            return <strong key={pIdx} className="text-zinc-100 font-semibold">{part.slice(2, -2)}</strong>;
                          }
                          if (part.startsWith('`') && part.endsWith('`')) {
                            return <code key={pIdx} className="px-1 py-0.5 rounded bg-zinc-800 text-sky-300 text-[10px]">{part.slice(1, -1)}</code>;
                          }
                          return <React.Fragment key={pIdx}>{part}</React.Fragment>;
                        });
                      if (/^#{1,4}\s+/.test(trimmed)) {
                        return (
                          <div key={lIdx} className="text-blue-300 font-bold text-[11px] pt-1 border-b border-zinc-800/60 pb-0.5">
                            {formatInline(trimmed.replace(/^#{1,4}\s+/, '').replace(/\s*#{1,4}$/, ''))}
                          </div>
                        );
                      }
                      if (/^[-*]\s+/.test(trimmed)) {
                        return (
                          <div key={lIdx} className="flex items-start space-x-1.5 pl-1">
                            <span className="text-blue-400 mt-0.5">•</span>
                            <span className="flex-1">{formatInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
                          </div>
                        );
                      }
                      return <div key={lIdx}>{formatInline(trimmed)}</div>;
                    })}
                  </div>
                </div>
              );
            })}

            <ReasoningTrace
              isStreaming={isThinking}
              steps={thinkingSteps}
              thinkingText={thinkingText}
              elapsedSec={thinkingElapsed}
            />
          </div>
        </aside>
      )}

      {/* Stage Resume Modal */}
      {resumeModalOpen && (
        <StageResumeModal
          isOpen={resumeModalOpen}
          projectId={project.id}
          workflowType={project.workflow_type}
          onClose={() => setResumeModalOpen(false)}
          onUploadSuccess={(updatedProject: ProjectData, stg: number) => {
            setProject(updatedProject);
            handleSelectStage(stg);
            setResumeModalOpen(false);
          }}
        />
      )}
    </div>
  );
}
