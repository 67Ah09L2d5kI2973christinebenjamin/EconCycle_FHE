// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool, euint64 } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract EconCycleFHE is SepoliaConfig {
    struct EncryptedEconomicData {
        uint256 id;
        address contributor;
        euint32 encryptedGDP;
        euint32 encryptedInflation;
        euint32 encryptedUnemployment;
        euint32 encryptedYear;
        uint256 timestamp;
    }

    struct CycleAnalysis {
        euint32 encryptedCycleScore;
        euint32 encryptedCycleLength;
        bool isRevealed;
        uint256 timestamp;
    }

    mapping(uint256 => EncryptedEconomicData) public economicData;
    mapping(uint256 => CycleAnalysis) public cycleAnalyses;
    uint256 public dataCount;
    
    mapping(uint256 => uint256) private requestToAnalysis;
    mapping(address => bool) public authorizedContributors;

    event DataSubmitted(uint256 indexed id, address indexed contributor);
    event AnalysisRequested(address indexed requester);
    event AnalysisCompleted(uint256 indexed analysisId);
    event AnalysisRevealed(uint256 indexed analysisId);

    modifier onlyContributor() {
        require(authorizedContributors[msg.sender], "Unauthorized contributor");
        _;
    }

    /// @notice Authorize a new data contributor
    function authorizeContributor(address contributor) public {
        authorizedContributors[contributor] = true;
    }

    /// @notice Submit encrypted economic data
    function submitEconomicData(
        euint32 gdp,
        euint32 inflation,
        euint32 unemployment,
        euint32 year
    ) public onlyContributor {
        dataCount++;
        economicData[dataCount] = EncryptedEconomicData({
            id: dataCount,
            contributor: msg.sender,
            encryptedGDP: gdp,
            encryptedInflation: inflation,
            encryptedUnemployment: unemployment,
            encryptedYear: year,
            timestamp: block.timestamp
        });

        emit DataSubmitted(dataCount, msg.sender);
    }

    /// @notice Request economic cycle analysis
    function requestCycleAnalysis(uint256 analysisId) public onlyContributor {
        bytes32[] memory ciphertexts = new bytes32[](dataCount * 4);
        
        uint counter = 0;
        for (uint i = 1; i <= dataCount; i++) {
            EncryptedEconomicData storage data = economicData[i];
            ciphertexts[counter++] = FHE.toBytes32(data.encryptedGDP);
            ciphertexts[counter++] = FHE.toBytes32(data.encryptedInflation);
            ciphertexts[counter++] = FHE.toBytes32(data.encryptedUnemployment);
            ciphertexts[counter++] = FHE.toBytes32(data.encryptedYear);
        }

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.analyzeCycles.selector);
        requestToAnalysis[reqId] = analysisId;

        emit AnalysisRequested(msg.sender);
    }

    /// @notice Analyze economic cycles
    function analyzeCycles(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 analysisId = requestToAnalysis[requestId];
        require(analysisId != 0, "Invalid request");

        FHE.checkSignatures(requestId, cleartexts, proof);

        uint32[] memory values = abi.decode(cleartexts, (uint32[]));
        
        // Simplified cycle analysis (real implementation would use time series analysis)
        euint32 totalScore = FHE.asEuint32(0);
        euint32 cycleCount = FHE.asEuint32(0);
        euint32 lastPeak = FHE.asEuint32(0);
        
        for (uint i = 0; i < values.length / 4; i++) {
            uint32 gdp = values[i*4];
            uint32 inflation = values[i*4+1];
            uint32 unemployment = values[i*4+2];
            uint32 year = values[i*4+3];
            
            // Simplified cycle detection (GDP growth slowing + inflation rising)
            euint32 currentScore = FHE.add(
                FHE.sub(FHE.asEuint32(100), FHE.asEuint32(gdp)), // Inverse GDP growth
                FHE.asEuint32(inflation)
            );
            
            // Detect cycle peaks (simplified)
            ebool isPeak = FHE.gt(currentScore, FHE.asEuint32(150));
            if (FHE.decrypt(isPeak)) {
                if (FHE.decrypt(FHE.gt(lastPeak, FHE.asEuint32(0)))) {
                    euint32 cycleLength = FHE.sub(FHE.asEuint32(year), lastPeak);
                    totalScore = FHE.add(totalScore, cycleLength);
                    cycleCount = FHE.add(cycleCount, FHE.asEuint32(1));
                }
                lastPeak = FHE.asEuint32(year);
            }
        }

        euint32 avgCycleLength = FHE.asEuint32(0);
        if (FHE.decrypt(FHE.gt(cycleCount, FHE.asEuint32(0)))) {
            avgCycleLength = FHE.div(totalScore, cycleCount);
        }

        cycleAnalyses[analysisId] = CycleAnalysis({
            encryptedCycleScore: totalScore,
            encryptedCycleLength: avgCycleLength,
            isRevealed: false,
            timestamp: block.timestamp
        });

        emit AnalysisCompleted(analysisId);
    }

    /// @notice Request analysis reveal
    function requestAnalysisReveal(uint256 analysisId) public onlyContributor {
        CycleAnalysis storage analysis = cycleAnalyses[analysisId];
        require(!analysis.isRevealed, "Already revealed");
        require(FHE.isInitialized(analysis.encryptedCycleScore), "No analysis");

        bytes32[] memory ciphertexts = new bytes32[](2);
        ciphertexts[0] = FHE.toBytes32(analysis.encryptedCycleScore);
        ciphertexts[1] = FHE.toBytes32(analysis.encryptedCycleLength);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.finalizeReveal.selector);
        requestToAnalysis[reqId] = analysisId;
    }

    /// @notice Finalize analysis reveal
    function finalizeReveal(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 analysisId = requestToAnalysis[requestId];
        require(analysisId != 0, "Invalid request");

        FHE.checkSignatures(requestId, cleartexts, proof);

        cycleAnalyses[analysisId].isRevealed = true;
        emit AnalysisRevealed(analysisId);
    }

    /// @notice Get data count
    function getDataCount() public view returns (uint256) {
        return dataCount;
    }

    /// @notice Check if analysis exists
    function hasAnalysis(uint256 analysisId) public view returns (bool) {
        return FHE.isInitialized(cycleAnalyses[analysisId].encryptedCycleScore);
    }
}