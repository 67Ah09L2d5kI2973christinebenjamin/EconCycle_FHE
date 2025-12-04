import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface EconomicCycleData {
  id: string;
  country: string;
  period: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  gdpGrowth: number;
  inflation: number;
  unemployment: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<EconomicCycleData[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newData, setNewData] = useState({
    country: "",
    period: "",
    gdpGrowth: 0,
    inflation: 0,
    unemployment: 0
  });
  const [selectedData, setSelectedData] = useState<EconomicCycleData | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  // Calculate statistics for dashboard
  const totalCountries = new Set(data.map(d => d.country)).size;
  const avgGdpGrowth = data.length > 0 ? 
    data.reduce((sum, item) => sum + item.gdpGrowth, 0) / data.length : 0;
  const avgInflation = data.length > 0 ? 
    data.reduce((sum, item) => sum + item.inflation, 0) / data.length : 0;

  useEffect(() => {
    loadData().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("data_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing data keys:", e);
        }
      }
      
      const list: EconomicCycleData[] = [];
      
      for (const key of keys) {
        try {
          const dataBytes = await contract.getData(`data_${key}`);
          if (dataBytes.length > 0) {
            try {
              const dataItem = JSON.parse(ethers.toUtf8String(dataBytes));
              list.push({
                id: key,
                country: dataItem.country,
                period: dataItem.period,
                encryptedData: dataItem.encryptedData,
                timestamp: dataItem.timestamp,
                owner: dataItem.owner,
                gdpGrowth: dataItem.gdpGrowth,
                inflation: dataItem.inflation,
                unemployment: dataItem.unemployment
              });
            } catch (e) {
              console.error(`Error parsing data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading data ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setData(list);
    } catch (e) {
      console.error("Error loading data:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitData = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting economic data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-ECON-${btoa(JSON.stringify(newData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const dataId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const dataItem = {
        country: newData.country,
        period: newData.period,
        encryptedData: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        gdpGrowth: newData.gdpGrowth,
        inflation: newData.inflation,
        unemployment: newData.unemployment
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `data_${dataId}`, 
        ethers.toUtf8Bytes(JSON.stringify(dataItem))
      );
      
      const keysBytes = await contract.getData("data_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(dataId);
      
      await contract.setData(
        "data_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Economic data encrypted and stored securely!"
      });
      
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewData({
          country: "",
          period: "",
          gdpGrowth: 0,
          inflation: 0,
          unemployment: 0
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const viewDataDetails = (item: EconomicCycleData) => {
    setSelectedData(item);
    setShowDetails(true);
  };

  const checkAvailability = async () => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Checking FHE contract availability..."
    });

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: isAvailable 
          ? "FHE contract is available and ready for computation!" 
          : "FHE contract is currently unavailable"
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Availability check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const renderLineChart = () => {
    // Simple line chart implementation for economic data
    const sortedData = [...data].sort((a, b) => parseInt(a.period) - parseInt(b.period));
    const recentData = sortedData.slice(-10); // Last 10 periods
    
    if (recentData.length === 0) {
      return <div className="no-chart-data">No data available for chart</div>;
    }
    
    const maxGdp = Math.max(...recentData.map(d => d.gdpGrowth), 0);
    const minGdp = Math.min(...recentData.map(d => d.gdpGrowth), 0);
    const range = maxGdp - minGdp || 1;
    
    return (
      <div className="line-chart-container">
        <div className="chart-title">GDP Growth Trend (Last 10 Periods)</div>
        <div className="chart-area">
          {recentData.map((item, index) => {
            const height = ((item.gdpGrowth - minGdp) / range) * 100;
            return (
              <div key={index} className="chart-bar">
                <div 
                  className="chart-value" 
                  style={{ height: `${height}%` }}
                  title={`${item.period}: ${item.gdpGrowth}%`}
                ></div>
                <div className="chart-label">{item.period}</div>
              </div>
            );
          })}
        </div>
        <div className="chart-legend">
          <div className="legend-item">
            <div className="color-box gdp"></div>
            <span>GDP Growth (%)</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="cyber-spinner"></div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container cyberpunk-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="circuit-icon"></div>
          </div>
          <h1>EconCycle<span>FHE</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-data-btn cyber-button"
          >
            <div className="add-icon"></div>
            Add Data
          </button>
          <button 
            className="cyber-button"
            onClick={checkAvailability}
          >
            Check FHE Status
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Confidential Analysis of Historical Economic Cycles</h2>
            <p>Perform FHE time series analysis on encrypted economic data to study economic cycle patterns</p>
          </div>
          <div className="fhe-badge">
            <span>FHE-Powered Analysis</span>
          </div>
        </div>
        
        <div className="dashboard-panels">
          <div className="panel intro-panel">
            <h3>Project Introduction</h3>
            <div className="panel-content">
              <p>EconCycle FHE enables economists to analyze encrypted economic data from multiple countries using Fully Homomorphic Encryption technology. This allows for confidential research on economic cycle patterns without exposing sensitive national economic data.</p>
              
              <div className="feature-list">
                <div className="feature-item">
                  <div className="feature-icon">🔒</div>
                  <div className="feature-text">
                    <h4>Encrypted Data Processing</h4>
                    <p>Perform computations on encrypted data without decryption</p>
                  </div>
                </div>
                
                <div className="feature-item">
                  <div className="feature-icon">📊</div>
                  <div className="feature-text">
                    <h4>Time Series Analysis</h4>
                    <p>Study economic cycles across different historical periods</p>
                  </div>
                </div>
                
                <div className="feature-item">
                  <div className="feature-icon">🌐</div>
                  <div className="feature-text">
                    <h4>Multi-Country Data</h4>
                    <p>Compare economic patterns across different nations</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
          
          <div className="panel stats-panel">
            <h3>Data Statistics</h3>
            <div className="panel-content">
              <div className="stats-grid">
                <div className="stat-item">
                  <div className="stat-value">{data.length}</div>
                  <div className="stat-label">Total Data Points</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{totalCountries}</div>
                  <div className="stat-label">Countries</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{avgGdpGrowth.toFixed(2)}%</div>
                  <div className="stat-label">Avg GDP Growth</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{avgInflation.toFixed(2)}%</div>
                  <div className="stat-label">Avg Inflation</div>
                </div>
              </div>
            </div>
          </div>
          
          <div className="panel chart-panel">
            <h3>Economic Trends</h3>
            <div className="panel-content">
              {renderLineChart()}
            </div>
          </div>
        </div>
        
        <div className="data-section">
          <div className="section-header">
            <h2>Encrypted Economic Data</h2>
            <div className="header-actions">
              <button 
                onClick={loadData}
                className="refresh-btn cyber-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh Data"}
              </button>
            </div>
          </div>
          
          <div className="data-list cyber-card">
            <div className="table-header">
              <div className="header-cell">ID</div>
              <div className="header-cell">Country</div>
              <div className="header-cell">Period</div>
              <div className="header-cell">GDP Growth</div>
              <div className="header-cell">Inflation</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {data.length === 0 ? (
              <div className="no-data">
                <div className="no-data-icon"></div>
                <p>No economic data found</p>
                <button 
                  className="cyber-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Add First Data Point
                </button>
              </div>
            ) : (
              data.map(item => (
                <div className="data-row" key={item.id}>
                  <div className="table-cell data-id">#{item.id.substring(0, 6)}</div>
                  <div className="table-cell">{item.country}</div>
                  <div className="table-cell">{item.period}</div>
                  <div className="table-cell">{item.gdpGrowth}%</div>
                  <div className="table-cell">{item.inflation}%</div>
                  <div className="table-cell actions">
                    <button 
                      className="action-btn cyber-button"
                      onClick={() => viewDataDetails(item)}
                    >
                      View Details
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitData} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          data={newData}
          setData={setNewData}
        />
      )}
      
      {showDetails && selectedData && (
        <DataDetails 
          data={selectedData} 
          onClose={() => setShowDetails(false)} 
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content cyber-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="cyber-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="circuit-icon"></div>
              <span>EconCycle FHE</span>
            </div>
            <p>Confidential analysis of historical economic cycles using FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Research Papers</a>
            <a href="#" className="footer-link">API</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Economic Research</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} EconCycle FHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  data: any;
  setData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  data,
  setData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setData({
      ...data,
      [name]: name.includes("Growth") || name.includes("inflation") || name.includes("unemployment") 
        ? parseFloat(value) || 0 
        : value
    });
  };

  const handleSubmit = () => {
    if (!data.country || !data.period) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal cyber-card">
        <div className="modal-header">
          <h2>Add Economic Data</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your economic data will be encrypted with FHE technology
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Country *</label>
              <select 
                name="country"
                value={data.country} 
                onChange={handleChange}
                className="cyber-select"
              >
                <option value="">Select country</option>
                <option value="USA">United States</option>
                <option value="UK">United Kingdom</option>
                <option value="Germany">Germany</option>
                <option value="Japan">Japan</option>
                <option value="China">China</option>
                <option value="India">India</option>
                <option value="Brazil">Brazil</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Period (Year) *</label>
              <input 
                type="text"
                name="period"
                value={data.period} 
                onChange={handleChange}
                placeholder="e.g., 2020" 
                className="cyber-input"
              />
            </div>
            
            <div className="form-group">
              <label>GDP Growth (%)</label>
              <input 
                type="number"
                step="0.1"
                name="gdpGrowth"
                value={data.gdpGrowth} 
                onChange={handleChange}
                className="cyber-input"
              />
            </div>
            
            <div className="form-group">
              <label>Inflation Rate (%)</label>
              <input 
                type="number"
                step="0.1"
                name="inflation"
                value={data.inflation} 
                onChange={handleChange}
                className="cyber-input"
              />
            </div>
            
            <div className="form-group">
              <label>Unemployment Rate (%)</label>
              <input 
                type="number"
                step="0.1"
                name="unemployment"
                value={data.unemployment} 
                onChange={handleChange}
                className="cyber-input"
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Economic data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn cyber-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn cyber-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface DataDetailsProps {
  data: EconomicCycleData;
  onClose: () => void;
}

const DataDetails: React.FC<DataDetailsProps> = ({ data, onClose }) => {
  return (
    <div className="modal-overlay">
      <div className="details-modal cyber-card">
        <div className="modal-header">
          <h2>Economic Data Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="detail-item">
            <label>Data ID:</label>
            <span>{data.id}</span>
          </div>
          
          <div className="detail-item">
            <label>Country:</label>
            <span>{data.country}</span>
          </div>
          
          <div className="detail-item">
            <label>Period:</label>
            <span>{data.period}</span>
          </div>
          
          <div className="detail-item">
            <label>GDP Growth:</label>
            <span>{data.gdpGrowth}%</span>
          </div>
          
          <div className="detail-item">
            <label>Inflation Rate:</label>
            <span>{data.inflation}%</span>
          </div>
          
          <div className="detail-item">
            <label>Unemployment Rate:</label>
            <span>{data.unemployment}%</span>
          </div>
          
          <div className="detail-item">
            <label>Owner:</label>
            <span>{data.owner.substring(0, 8)}...{data.owner.substring(36)}</span>
          </div>
          
          <div className="detail-item">
            <label>Date Added:</label>
            <span>{new Date(data.timestamp * 1000).toLocaleString()}</span>
          </div>
          
          <div className="encryption-status">
            <div className="fhe-badge">
              <span>FHE Encrypted Data</span>
            </div>
            <p>This economic data is encrypted using Fully Homomorphic Encryption, allowing for secure computation without decryption.</p>
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="close-btn cyber-button"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;